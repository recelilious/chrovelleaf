//! Outgoing primary-button drags through Windows OLE and the Shell drag-image manager.

use super::Operation;
use std::{mem::size_of, os::windows::ffi::OsStrExt, path::PathBuf, ptr};
use windows::{
    core::{Error, Result},
    Win32::{
        Foundation::{COLORREF, E_INVALIDARG, E_UNEXPECTED, POINT, SIZE},
        Graphics::Gdi::{
            CreateDIBSection, DeleteObject, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS,
        },
        System::{
            Com::{
                CoCreateInstance, IDataObject, CLSCTX_INPROC_SERVER, DVASPECT_CONTENT, FORMATETC,
                STGMEDIUM, STGMEDIUM_0, TYMED_HGLOBAL,
            },
            Memory::{GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE},
            Ole::{
                IDropSource, OleInitialize, OleUninitialize, ReleaseStgMedium, CF_HDROP,
                CF_UNICODETEXT, DROPEFFECT, DROPEFFECT_COPY, DROPEFFECT_LINK, DROPEFFECT_MOVE,
                DROPEFFECT_NONE, DROPEFFECT_SCROLL,
            },
        },
        UI::{
            Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON, VK_RBUTTON},
            Shell::{
                CLSID_DragDropHelper, IDragSourceHelper, SHCreateDataObject, SHDoDragDrop,
                DROPFILES, SHDRAGIMAGE,
            },
            WindowsAndMessaging::{GetSystemMetrics, SM_SWAPBUTTON},
        },
    },
};

/// Standard Windows text and file-list representations. Paths stay in native encoding.
#[derive(Clone, Copy, Debug, Default)]
pub struct DragData<'a> {
    pub text: Option<&'a str>,
    pub paths: &'a [PathBuf],
}

/// The preview bitmap and pointer offset in physical pixels.
#[derive(Clone, Copy, Debug)]
pub struct DragImage<'a> {
    pub width: u32,
    pub height: u32,
    /// Tightly packed rows in top-to-bottom order, with straight-alpha RGBA pixels.
    pub rgba: &'a [u8],
    pub hotspot: (u32, u32),
}

/// Run the Shell drag loop on the source's UI thread, initialized for single-threaded COM.
///
/// Call after a primary-button drag gesture while the button is still held. OLE pumps messages
/// until the drag ends. Leave any mutable UI borrows before entering the loop. The returned
/// operation describes the target's result. The caller owns any source-side changes.
pub fn drag(
    data: DragData<'_>,
    image: DragImage<'_>,
    allowed: &[Operation],
) -> Result<Option<Operation>> {
    let allowed = allowed
        .iter()
        .fold(DROPEFFECT_NONE, |mask, operation| mask | effect(*operation));
    if allowed == DROPEFFECT_NONE || (data.text.is_none() && data.paths.is_empty()) {
        return Err(invalid("A drag needs a payload and an allowed operation"));
    }
    let dimensions = dimensions(image)?;
    let text = data.text.map(unicode_text).transpose()?;
    let paths = if data.paths.is_empty() {
        None
    } else {
        Some(file_list(data.paths)?)
    };

    // SAFETY: The caller runs on the source UI thread. This guard balances every successful
    // OleInitialize, including S_FALSE returned to an already initialized STA.
    let _ole = unsafe { OleApartment::initialize()? };
    if !primary_button_down() {
        return Ok(None);
    }
    // SAFETY: OLE is initialized on this thread. The installed bitmap and storage media are
    // owned by the Shell object after the corresponding calls succeed.
    unsafe {
        let object: IDataObject = SHCreateDataObject(None, None, None::<&IDataObject>)?;
        if let Some(text) = text {
            set_global_data(&object, CF_UNICODETEXT.0, &text)?;
        }
        if let Some(paths) = paths {
            set_global_data(&object, CF_HDROP.0, &paths)?;
        }
        install_image(&object, image, dimensions)?;
        if !primary_button_down() {
            return Ok(None);
        }
        let effect = SHDoDragDrop(None, &object, None::<&IDropSource>, allowed)?;
        completed(effect, allowed)
    }
}

fn primary_button_down() -> bool {
    // SAFETY: Reading these system values has no memory preconditions. GetAsyncKeyState reports
    // physical buttons, so map the logical primary button using the user's system setting.
    unsafe {
        let primary = if GetSystemMetrics(SM_SWAPBUTTON) == 0 {
            VK_LBUTTON
        } else {
            VK_RBUTTON
        };
        GetAsyncKeyState(i32::from(primary.0)) < 0
    }
}

struct OleApartment;

impl OleApartment {
    unsafe fn initialize() -> Result<Self> {
        unsafe { OleInitialize(None)? };
        Ok(Self)
    }
}

impl Drop for OleApartment {
    fn drop(&mut self) {
        unsafe { OleUninitialize() };
    }
}

fn dimensions(image: DragImage<'_>) -> Result<SIZE> {
    let size = i32::try_from(image.width)
        .ok()
        .zip(i32::try_from(image.height).ok());
    let bytes = u64::from(image.width) * u64::from(image.height);
    match size {
        Some((cx, cy))
            if cx > 0
                && cy > 0
                && image.hotspot.0 < image.width
                && image.hotspot.1 < image.height
                && bytes.checked_mul(4) == Some(image.rgba.len() as u64) =>
        {
            Ok(SIZE { cx, cy })
        }
        _ => Err(invalid("Invalid RGBA drag image dimensions or hotspot")),
    }
}

fn invalid(detail: &str) -> Error {
    Error::new(E_INVALIDARG, detail)
}

fn wide_bytes(units: impl IntoIterator<Item = u16>) -> Vec<u8> {
    units.into_iter().flat_map(u16::to_le_bytes).collect()
}

fn unicode_text(text: &str) -> Result<Vec<u8>> {
    if text.contains('\0') {
        return Err(invalid("Drag text contains an embedded NUL"));
    }
    let text = text
        .replace("\r\n", "\n")
        .replace('\r', "\n")
        .replace('\n', "\r\n");
    Ok(wide_bytes(text.encode_utf16().chain([0])))
}

fn file_list(paths: &[PathBuf]) -> Result<Vec<u8>> {
    let mut payload: Vec<u8> = [size_of::<DROPFILES>() as u32, 0, 0, 0, 1]
        .into_iter()
        .flat_map(u32::to_le_bytes)
        .collect();
    for path in paths {
        let name = path.as_os_str().encode_wide();
        if !path.is_absolute() || name.clone().any(|unit| unit == 0) || !path.exists() {
            return Err(invalid(
                "Each drag path must be absolute, NUL-free and existing",
            ));
        }
        payload.extend(name.chain([0]).flat_map(u16::to_le_bytes));
    }
    payload.extend([0, 0]);
    Ok(payload)
}

unsafe fn set_global_data(object: &IDataObject, format: u16, bytes: &[u8]) -> Result<()> {
    // SAFETY: The locked movable allocation has the exact byte length we copy to it. SetData
    // takes its ownership only on success. ReleaseStgMedium handles all earlier error paths.
    unsafe {
        let memory = GlobalAlloc(GMEM_MOVEABLE, bytes.len())?;
        let mut medium = STGMEDIUM {
            tymed: TYMED_HGLOBAL.0 as u32,
            u: STGMEDIUM_0 { hGlobal: memory },
            pUnkForRelease: Default::default(),
        };
        let data = GlobalLock(memory).cast::<u8>();
        if data.is_null() {
            let error = Error::from_thread();
            ReleaseStgMedium(&mut medium);
            return Err(error);
        }
        ptr::copy_nonoverlapping(bytes.as_ptr(), data, bytes.len());
        let _ = GlobalUnlock(memory);
        let format = FORMATETC {
            cfFormat: format,
            ptd: ptr::null_mut(),
            dwAspect: DVASPECT_CONTENT.0,
            lindex: -1,
            tymed: TYMED_HGLOBAL.0 as u32,
        };
        let result = object.SetData(&format, &medium, true);
        if result.is_err() {
            ReleaseStgMedium(&mut medium);
        }
        result
    }
}

unsafe fn install_image(object: &IDataObject, image: DragImage<'_>, size: SIZE) -> Result<()> {
    // SAFETY: Image geometry was validated. The DIB has a four-byte pixel stride with no row
    // padding. InitializeFromBitmap takes ownership of the bitmap.
    unsafe {
        let helper: IDragSourceHelper =
            CoCreateInstance(&CLSID_DragDropHelper, None, CLSCTX_INPROC_SERVER)?;
        let info = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: size.cx,
                biHeight: -size.cy,
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB.0,
                ..Default::default()
            },
            ..Default::default()
        };
        let mut pixels = ptr::null_mut();
        let bitmap = CreateDIBSection(None, &info, DIB_RGB_COLORS, &mut pixels, None, 0)?;
        if pixels.is_null() {
            let _ = DeleteObject(bitmap.into());
            return Err(Error::new(
                E_UNEXPECTED,
                "The Windows drag bitmap has no pixel storage",
            ));
        }
        for (index, pixel) in image.rgba.chunks_exact(4).enumerate() {
            let bgra = [pixel[2], pixel[1], pixel[0], pixel[3]];
            ptr::copy_nonoverlapping(bgra.as_ptr(), pixels.cast::<u8>().add(index * 4), 4);
        }
        let native = SHDRAGIMAGE {
            sizeDragImage: size,
            ptOffset: POINT {
                x: image.hotspot.0 as i32,
                y: image.hotspot.1 as i32,
            },
            hbmpDragImage: bitmap,
            crColorKey: COLORREF(u32::MAX),
        };
        helper.InitializeFromBitmap(&native, object)
    }
}

fn effect(operation: Operation) -> DROPEFFECT {
    match operation {
        Operation::Copy => DROPEFFECT_COPY,
        Operation::Move => DROPEFFECT_MOVE,
        Operation::Link => DROPEFFECT_LINK,
    }
}

fn completed(effect: DROPEFFECT, allowed: DROPEFFECT) -> Result<Option<Operation>> {
    let effect = DROPEFFECT(effect.0 & !DROPEFFECT_SCROLL.0);
    if effect == DROPEFFECT_NONE {
        return Ok(None);
    }
    let operation = match effect {
        DROPEFFECT_COPY => Some(Operation::Copy),
        DROPEFFECT_MOVE => Some(Operation::Move),
        DROPEFFECT_LINK => Some(Operation::Link),
        _ => None,
    };
    if operation.is_some() && allowed.0 & effect.0 != 0 {
        Ok(operation)
    } else {
        Err(Error::new(
            E_UNEXPECTED,
            "The Shell returned an invalid or disallowed drag effect",
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn prepares_unicode_text_and_native_file_list() {
        assert_eq!(
            unicode_text("a\n文\rz\r\n").unwrap(),
            wide_bytes("a\r\n文\r\nz\r\n\0".encode_utf16())
        );
        assert!(unicode_text("inside\0terminator").is_err());
        let path = std::env::current_exe().unwrap();
        let payload = file_list(&[path.clone(), path.clone()]).unwrap();
        assert_eq!(
            &payload[..4],
            &(size_of::<DROPFILES>() as u32).to_le_bytes()
        );
        assert_eq!(&payload[16..20], &1u32.to_le_bytes());
        let name = path.as_os_str().encode_wide();
        assert_eq!(
            &payload[20..],
            wide_bytes(name.clone().chain([0]).chain(name).chain([0, 0]))
        );
        assert!(file_list(&[PathBuf::from("relative.txt")]).is_err());
    }

    #[test]
    fn rejects_wrong_image_size_and_ambiguous_or_disallowed_effects() {
        let image = DragImage {
            width: 2,
            height: 1,
            rgba: &[0; 8],
            hotspot: (1, 0),
        };
        assert!(dimensions(image).is_ok());
        assert!(dimensions(DragImage {
            rgba: &[0; 7],
            ..image
        })
        .is_err());
        assert!(dimensions(DragImage {
            hotspot: (2, 0),
            ..image
        })
        .is_err());
        let allowed = DROPEFFECT_COPY | DROPEFFECT_LINK;
        assert_eq!(completed(DROPEFFECT_NONE, allowed).unwrap(), None);
        assert_eq!(
            completed(DROPEFFECT_COPY | DROPEFFECT_SCROLL, allowed).unwrap(),
            Some(Operation::Copy)
        );
        assert_eq!(
            completed(DROPEFFECT_LINK, allowed).unwrap(),
            Some(Operation::Link)
        );
        assert!(completed(DROPEFFECT_MOVE, allowed).is_err());
        assert!(completed(DROPEFFECT_COPY | DROPEFFECT_LINK, allowed).is_err());
    }
}
