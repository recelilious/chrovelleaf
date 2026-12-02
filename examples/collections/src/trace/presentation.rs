use super::*;

pub fn run_presentation(output: PathBuf) -> Result<(), Box<dyn Error>> {
    fs::create_dir_all(&output)?;
    let window = CollectionsPages::new()?;
    let requests = Rc::new(RefCell::new(Vec::new()));
    let recorded = requests.clone();
    window.on_request(move |page, generation| recorded.borrow_mut().push((page, generation)));

    let pages = window.clone_strong();
    let (sender, receiver) = std::sync::mpsc::channel();
    slint::spawn_local(async move {
        let mut evidence = String::new();
        let mut observed = 0;
        let mut check = |step: &str, expected: &[(&str, i32)]| {
            let events = requests.borrow();
            let delta = events[observed..]
                .iter()
                .map(|(page, generation)| (page.as_str(), *generation));
            assert!(
                delta.eq(expected.iter().copied()),
                "{step}: {:?}",
                &events[observed..]
            );
            observed = events.len();
            evidence.push_str(&format!("{step}\t{expected:?}\n"));
        };

        wait(60).await;
        check("initial-hidden", &[]);
        pages.set_rectangle_shown(true);
        wait(30).await;
        check("initial-shown", &[("rectangle", 0)]);

        pages.set_pending(true);
        wait(30).await;
        check("append-pending-while-presented", &[]);
        pages.set_rectangle_shown(false);
        pages.set_generation(1);
        pages.set_pending(false);
        wait(30).await;
        check("closed-during-append", &[]);
        pages.set_rectangle_shown(true);
        wait(30).await;
        check("reopened-pending-generation", &[("rectangle", 1)]);

        pages.set_generation(2);
        pages.set_rectangle_shown(false);
        wait(30).await;
        check("hidden-before-timer", &[]);
        pages.set_rectangle_shown(true);
        wait(30).await;
        check("reopened-before-timer", &[("rectangle", 2)]);
        pages.set_rectangle_shown(false);
        wait(30).await;
        pages.set_rectangle_shown(true);
        wait(30).await;
        check("reopened-same-generation", &[]);
        pages.set_rectangle_shown(false);

        pages.set_selected_key("files".into());
        wait(30).await;
        check("files-tab-active", &[("tab", 2)]);
        pages.set_selected_key("overview".into());
        wait(30).await;
        pages.set_generation(3);
        wait(30).await;
        check("files-tab-closed", &[]);
        pages.set_selected_key("files".into());
        wait(30).await;
        check("files-tab-reopened", &[("tab", 3)]);

        pages.set_selected_key("details".into());
        wait(30).await;
        check("disclosure-closed", &[]);
        pages.set_details_expanded(true);
        wait(30).await;
        check("disclosure-opened", &[("disclosure", 3)]);
        pages.set_details_expanded(false);
        pages.set_generation(4);
        wait(30).await;
        check("disclosure-closed-generation", &[]);
        pages.set_details_expanded(true);
        wait(30).await;
        check("disclosure-reopened", &[("disclosure", 4)]);

        pages.set_selected_key("overview".into());
        wait(30).await;
        pages.set_generation(5);
        wait(30).await;
        check("expanded-disclosure-in-inactive-tab", &[]);
        pages.set_selected_key("details".into());
        wait(30).await;
        check("expanded-disclosure-in-reopened-tab", &[("disclosure", 5)]);

        print!("{evidence}");
        sender
            .send(fs::write(
                output.join("collections-presentation-native.tsv"),
                evidence,
            ))
            .unwrap();
        slint::quit_event_loop().unwrap();
    })?;
    window.run()?;
    receiver.recv()??;
    Ok(())
}
