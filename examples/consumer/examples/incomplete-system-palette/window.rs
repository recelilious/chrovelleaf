use super::*;
use std::{future::poll_fn, path::PathBuf, task::Poll, time::Instant};

async fn sleep(ms: u64) {
    let ready = Rc::new(Cell::new(false));
    let mut started = false;
    poll_fn(|context| {
        if ready.get() {
            return Poll::Ready(());
        }
        if !started {
            started = true;
            let ready = ready.clone();
            let waker = context.waker().clone();
            slint::Timer::single_shot(Duration::from_millis(ms), move || {
                ready.set(true);
                waker.wake();
            });
        }
        Poll::Pending
    })
    .await;
}

fn revealed(ui: &PaletteProbe) -> bool {
    ElementHandle::find_by_accessible_label(ui, "pending")
        .any(|node| node.accessible_role() == Some(AccessibleRole::ProgressIndicator))
}

async fn verify_pending(
    ui: &PaletteProbe,
    dark: bool,
    label: &str,
    checks: &mut Checks,
    ordinary_disabled: &Frame,
    output: &Path,
) -> Result<(), Box<dyn Error>> {
    let system = palette();
    apply(ui, dark, Some(Default::default()));
    let start = Instant::now();
    ui.set_pending(true);
    sleep(40).await;
    let early = Frame::read(ui);
    checks.check(
        &format!("{label}: pending entry keeps label and focus"),
        early.has_content() && !revealed(ui) && ui.get_focus_visible(),
    );
    early.save(Some(output), &format!("{label}-pending-empty"))?;

    sleep(390).await;
    let palette_change = start.elapsed();
    apply(ui, dark, Some(system.clone()));
    let restored = Frame::read(ui);
    checks.check(
        &format!("{label}: live palette restores before reveal"),
        restored.face() == pixels(system.button_text) && restored.has_content() && !revealed(ui),
    );
    restored.save(Some(output), &format!("{label}-pending-restored"))?;

    sleep(670).await;
    let reveal_sample = start.elapsed();
    let shown = Frame::read(ui);
    checks.check(
        &format!("{label}: reveal retained its original timer"),
        revealed(ui)
            && shown.face() == pixels(system.gray_text)
            && shown.has_content()
            && reveal_sample.saturating_sub(palette_change) < Duration::from_secs(1),
    );
    shown.save(Some(output), &format!("{label}-pending-revealed"))?;

    let mut without_track = system.clone();
    without_track.canvas = Color::default();
    apply(ui, dark, Some(without_track));
    let fallback = Frame::read(ui);
    checks.check(
        &format!("{label}: missing track keeps the ordinary pending arc and face"),
        revealed(ui)
            && fallback.face() == ordinary_disabled.face()
            && fallback.has_content()
            && ui.get_focus_visible(),
    );
    fallback.save(Some(output), &format!("{label}-pending-missing-track"))?;
    apply(ui, dark, Some(system));
    let shown_again = Frame::read(ui);
    checks.check(
        &format!("{label}: restoring track keeps the visible forced arc"),
        revealed(ui)
            && shown_again.face() == shown.face()
            && shown_again.has_content()
            && ui.get_focus_visible(),
    );

    apply(ui, dark, Some(Default::default()));
    ui.set_pending(false);
    sleep(35).await;
    let canceled = Frame::read(ui);
    checks.check(
        &format!("{label}: cancellation returns readable content with focus"),
        canceled.has_content() && !revealed(ui) && ui.get_focus_visible(),
    );
    canceled.save(Some(output), &format!("{label}-pending-canceled"))?;
    println!(
        "{label}: palette changed at {} ms, sampled reveal at {} ms",
        palette_change.as_millis(),
        reveal_sample.as_millis()
    );
    Ok(())
}

async fn run(ui: &PaletteProbe, output: &Path) -> Result<(), Box<dyn Error>> {
    let mut checks = Checks::default();
    for dark in [false, true] {
        for subject in &SUBJECTS {
            let label = format!("{}-{}", subject.name, if dark { "dark" } else { "light" });
            let system = palette();
            ui.set_enabled(false);
            ui.set_outline(subject.outline);
            ui.set_link(subject.link);
            ui.set_static_color(subject.overlay);
            ui.set_caption("Readable".into());
            ui.window().dispatch_event(WindowEvent::PointerExited);
            apply(ui, dark, None);
            let disabled = Frame::read(ui);
            apply(ui, dark, Some(Default::default()));
            checks.check(
                &format!("{label}: disabled empty palette falls back"),
                Frame::read(ui).button() == disabled.button() && disabled.has_content(),
            );

            ui.set_enabled(true);
            apply(ui, dark, None);
            let ordinary = Frame::read(ui);
            let divider = ordinary.divider_pixels();
            apply(ui, dark, Some(Default::default()));
            let empty = Frame::read(ui);
            checks.check(
                &format!("{label}: idle empty palette falls back"),
                empty.button() == ordinary.button() && empty.has_content(),
            );
            checks.check(
                &format!("{label}: empty palette retains all separators"),
                empty.divider_pixels() == divider && divider.iter().all(|pixel| *pixel != BACKDROP),
            );
            empty.save(Some(output), &format!("{label}-empty"))?;
            apply(ui, dark, Some(system.clone()));
            let expected_face = if subject.outline {
                system.button_face
            } else {
                system.button_text
            };
            let complete = Frame::read(ui);
            checks.check(
                &format!("{label}: complete palette paints Button and separators"),
                complete.face() == pixels(expected_face)
                    && complete.has_content()
                    && complete.divider_pixels() == [pixels(system.button_border); 8],
            );

            ui.window().dispatch_event(WindowEvent::PointerMoved {
                position: LogicalPosition::new(76.0, 42.0),
            });
            let hover = Frame::read(ui);
            checks.check(
                &format!("{label}: complete hover uses Highlight"),
                ui.get_hovered()
                    && if subject.outline {
                        hover.border()
                    } else {
                        hover.face()
                    } == pixels(system.highlight),
            );
            ui.window().dispatch_event(WindowEvent::PointerExited);

            apply(ui, dark, None);
            ui.invoke_focus_subject();
            let ordinary_ring = Frame::read(ui).ring();
            apply(
                ui,
                dark,
                Some(ChrovelleafSystemColors {
                    highlight: Color::default(),
                    ..system.clone()
                }),
            );
            let focused = Frame::read(ui);
            checks.check(
                &format!("{label}: missing Highlight keeps keyboard focus and forced face"),
                focused.ring() == ordinary_ring
                    && ordinary_ring != BACKDROP
                    && focused.face() == pixels(expected_face)
                    && ui.get_focus_visible(),
            );
            focused.save(Some(output), &format!("{label}-focus-fallback"))?;
            apply(ui, dark, Some(system));
            checks.check(
                &format!("{label}: restoring palette restores Highlight"),
                Frame::read(ui).ring() == pixels(palette().highlight) && ui.get_focus_visible(),
            );

            if !subject.outline {
                verify_pending(ui, dark, &label, &mut checks, &disabled, output).await?;
            }
        }
    }
    checks.check(
        "native palette changes dispatch no activation or navigation",
        ui.get_activations() == 0 && ui.get_navigations() == 0,
    );
    let result = format!(
        "{} native window assertions, {} failures",
        checks.count,
        checks.failures.len()
    );
    fs::write(output.join("result.txt"), format!("{result}\n"))?;
    println!("{result}");
    if checks.failures.is_empty() {
        Ok(())
    } else {
        Err("native incomplete palette regression".into())
    }
}

pub(super) fn verify(output: PathBuf) -> Result<(), Box<dyn Error>> {
    let ui = PaletteProbe::new()?;
    show(&ui)?;
    let view = ui.clone_strong();
    let (send, receive) = std::sync::mpsc::channel::<Result<(), String>>();
    slint::spawn_local(async move {
        sleep(100).await;
        send.send(run(&view, &output).await.map_err(|err| err.to_string()))
            .unwrap();
        slint::quit_event_loop().unwrap();
    })?;
    slint::run_event_loop()?;
    receive.recv()?.map_err(Into::into)
}
