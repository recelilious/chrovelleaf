//! Host-side negotiation and typed data for the Slint transfer controls.

use std::path::PathBuf;

#[cfg(feature = "file-dialog")]
mod chooser;
#[cfg(feature = "file-dialog")]
pub use chooser::{choose_paths, FileDialogOptions};

#[cfg(all(
    feature = "clipboard-paste",
    any(target_os = "windows", target_os = "macos", target_os = "linux")
))]
mod clipboard;
#[cfg(all(
    feature = "clipboard-paste",
    any(target_os = "windows", target_os = "macos", target_os = "linux")
))]
pub use clipboard::read_clipboard_text;

#[cfg(all(windows, feature = "windows-drag-source"))]
pub mod windows_drag;

#[cfg(all(windows, feature = "windows-drop-target"))]
pub mod windows_drop;

#[cfg(all(target_os = "linux", feature = "wayland-file-drop"))]
pub mod wayland_drop;

#[cfg(all(target_os = "linux", feature = "wayland-drag-source"))]
pub mod wayland_drag;

#[cfg(all(target_os = "linux", feature = "x11-drag-source"))]
pub mod x11_drag;

#[cfg(all(target_os = "linux", feature = "x11-drop-target"))]
pub mod x11_drop;

#[cfg(all(
    target_os = "linux",
    any(feature = "wayland-file-drop", feature = "x11-drop-target")
))]
mod local_uri;

/// A drop operation supported by a source or destination.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Operation {
    Copy,
    Move,
    Link,
}

/// A representation of an offered item. Native paths retain their OS encoding.
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Data {
    Text(String),
    Path(PathBuf),
    Directory(PathBuf),
    Uri(String),
}

/// A representation and its adapter-supplied media type.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Representation {
    pub mime_type: String,
    pub data: Data,
}

/// An application-owned drag item with an identity stable for the offer.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Item {
    pub key: String,
    pub representations: Vec<Representation>,
}

impl Item {
    /// Construct a plain-text offer item.
    pub fn text(key: impl Into<String>, text: impl Into<String>) -> Self {
        Self {
            key: key.into(),
            representations: vec![Representation {
                mime_type: "text/plain".into(),
                data: Data::Text(text.into()),
            }],
        }
    }

    /// Construct a native path offer item from the adapter's type metadata.
    pub fn path(key: impl Into<String>, path: PathBuf, mime_type: impl Into<String>) -> Self {
        Self {
            key: key.into(),
            representations: vec![Representation {
                mime_type: mime_type.into(),
                data: if path.is_dir() {
                    Data::Directory(path)
                } else {
                    Data::Path(path)
                },
            }],
        }
    }
}

/// A source offer in display order, with operations in preference order.
#[derive(Clone, Debug)]
pub struct Offer {
    pub items: Vec<Item>,
    pub operations: Vec<Operation>,
}

/// Destination policy. An empty type list accepts all represented types.
#[derive(Clone, Debug)]
pub struct DropPolicy {
    pub accepted_types: Vec<String>,
    pub accepted_operations: Vec<Operation>,
}

impl Default for DropPolicy {
    fn default() -> Self {
        Self {
            accepted_types: Vec::new(),
            accepted_operations: vec![Operation::Copy],
        }
    }
}

fn matches_type(pattern: &str, media_type: &str) -> bool {
    let media_type = media_type.split(';').next().unwrap_or_default().trim();
    let Some((major, minor)) = media_type.split_once('/') else {
        return false;
    };
    if major.is_empty() || minor.is_empty() {
        return false;
    }
    let pattern = pattern.trim();
    pattern == "*/*"
        || pattern.eq_ignore_ascii_case(media_type)
        || pattern
            .strip_suffix("/*")
            .is_some_and(|prefix| prefix.eq_ignore_ascii_case(major))
}

impl DropPolicy {
    fn accepts(&self, item: &Item) -> bool {
        item.representations.iter().any(|representation| {
            self.accepted_types.is_empty()
                || self
                    .accepted_types
                    .iter()
                    .any(|pattern| matches_type(pattern, &representation.mime_type))
        })
    }

    /// Resolve the preferred compatible operation if at least one item is accepted.
    pub fn negotiate(&self, offer: &Offer) -> Option<Operation> {
        let operation = offer
            .operations
            .iter()
            .copied()
            .find(|operation| self.accepted_operations.contains(operation))?;
        offer
            .items
            .iter()
            .any(|item| self.accepts(item))
            .then_some(operation)
    }
}

/// Committed items and the negotiated effect. The host applies any data mutation.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Drop {
    pub operation: Operation,
    pub items: Vec<Item>,
}

/// One managed drag across the host's collection and drop surfaces.
#[derive(Default)]
pub struct DragSession {
    offer: Option<Offer>,
}

impl DragSession {
    /// Start an offer once. Returns false for an empty or already active session.
    pub fn begin(&mut self, offer: Offer) -> bool {
        if self.offer.is_some()
            || offer.operations.is_empty()
            || !offer
                .items
                .iter()
                .any(|item| !item.representations.is_empty())
        {
            return false;
        }
        self.offer = Some(offer);
        true
    }

    pub fn offer(&self) -> Option<&Offer> {
        self.offer.as_ref()
    }

    /// Rejecting a destination leaves the source offer available to other zones.
    pub fn commit(&mut self, policy: &DropPolicy) -> Option<Drop> {
        let operation = policy.negotiate(self.offer.as_ref()?)?;
        let items = self
            .offer
            .take()?
            .items
            .into_iter()
            .filter(|item| policy.accepts(item))
            .collect();
        Some(Drop { operation, items })
    }

    /// Return whether an active drag was canceled.
    pub fn cancel(&mut self) -> bool {
        self.offer.take().is_some()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejected_target_does_not_consume_an_offer() {
        let mut drag = DragSession::default();
        let offer = Offer {
            items: vec![Item::text("id", "dragged text")],
            operations: vec![Operation::Move, Operation::Copy],
        };
        assert!(drag.begin(offer.clone()));
        assert!(!drag.begin(offer));
        let rejected = DropPolicy {
            accepted_types: vec!["image/*".into()],
            ..DropPolicy::default()
        };
        assert_eq!(drag.commit(&rejected), None);
        assert!(drag.offer().is_some());
        let result = drag.commit(&DropPolicy::default()).unwrap();
        assert_eq!(result.operation, Operation::Copy);
        assert_eq!(result.items, vec![Item::text("id", "dragged text")]);
        assert!(drag.commit(&DropPolicy::default()).is_none());
        assert!(!drag.cancel());
    }

    #[test]
    fn commit_preserves_order_keys_and_all_representations_of_matches() {
        let mut text = Item::text("stable-text-key", "dragged text");
        text.representations.push(Representation {
            mime_type: "text/html; charset=UTF-8".into(),
            data: Data::Text("<b>dragged text</b>".into()),
        });
        let path = Item::path("path", PathBuf::from("Sample 文.txt"), "text/plain");
        let other = Item::path("excluded", PathBuf::from("Example.png"), "image/png");
        let offer = Offer {
            items: vec![text.clone(), other, path.clone()],
            operations: vec![Operation::Move, Operation::Copy],
        };
        let mut drag = DragSession::default();
        assert!(drag.begin(offer));
        let policy = DropPolicy {
            accepted_types: vec!["TEXT/*".into()],
            accepted_operations: vec![Operation::Copy, Operation::Move],
        };
        let result = drag.commit(&policy).unwrap();
        assert_eq!(result.operation, Operation::Move);
        assert_eq!(result.items, vec![text, path]);
    }

    #[test]
    fn empty_incompatible_and_canceled_offers_do_not_commit() {
        let mut drag = DragSession::default();
        let mut offer = Offer {
            items: vec![Item::text("id", "dragged text")],
            operations: vec![],
        };
        assert!(!drag.begin(offer.clone()));
        offer.operations.push(Operation::Link);
        assert!(drag.begin(offer));
        assert!(drag.commit(&DropPolicy::default()).is_none());
        assert!(drag.cancel());
        assert!(!drag.cancel());
        assert!(drag.commit(&DropPolicy::default()).is_none());
    }
}
