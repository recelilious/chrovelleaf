use super::*;

impl Trace {
    pub(super) async fn compare_loading(&mut self) -> Result<(), Box<dyn Error>> {
        self.window.invoke_set_reduced_motion(true);
        self.reset(0, false, Mode::Multiple, Style::Checkbox);
        self.window.set_loading(true);
        self.capture_loading("initial")?;
        self.window.invoke_set_reduced_motion(false);
        self.snapshot("loading-motion-first")?;
        wait(160).await;
        self.snapshot("loading-motion-second")?;
        self.window.invoke_set_reduced_motion(true);

        self.window.set_loading(false);
        self.window.set_custom_empty_content(true);
        self.capture_loading("initial-error")?;
        self.window.set_loading(true);
        self.capture_loading("custom-initial")?;
        self.window.set_loading(false);
        self.click(160.0, 112.0);
        assert!(self.window.get_loading());
        assert!(!self.window.get_custom_empty_content());
        self.capture_loading("initial-retry")?;

        self.window.set_loading(false);
        self.capture_loading("empty")?;
        self.window.set_empty_text("".into());
        self.capture_loading("default-empty")?;
        self.window.set_empty_text("No files".into());

        self.window.set_loading_more(true);
        self.window.set_has_more(true);
        wait(20).await;
        assert_eq!(self.state.borrow().load_requests, 0);
        self.capture_loading("append-empty")?;
        self.window.set_custom_empty_content(true);
        self.capture_loading("custom-append-empty")?;
        self.window.set_custom_empty_content(false);
        self.window.set_loading_more(false);
        wait(30).await;
        assert_eq!(self.state.borrow().load_requests, 1);

        self.reset(0, false, Mode::Multiple, Style::Checkbox);
        let rows = (0..6).map(|index| row(index, false)).collect::<Vec<_>>();
        self.replace_measured(rows.clone());
        self.window.set_has_more(true);
        wait(30).await;
        assert_eq!(self.state.borrow().load_requests, 1);
        self.capture_loading("append-ready")?;

        self.window.set_loading_more(true);
        self.scroll_loading(400.0);
        wait(20).await;
        assert_eq!(self.window.get_scroll_offset(), 154.0);
        assert_eq!(self.state.borrow().load_requests, 1);
        self.capture_loading("appending")?;

        self.window.set_loading_more(false);
        wait(30).await;
        assert_eq!(self.window.get_scroll_offset(), 94.0);
        assert_eq!(self.state.borrow().load_requests, 1);
        self.capture_loading("append-error")?;

        self.window.set_load_generation(1);
        wait(30).await;
        assert_eq!(self.state.borrow().load_requests, 2);
        self.window.set_loading_more(true);
        self.scroll_loading(400.0);
        wait(20).await;
        self.capture_loading("append-retry")?;

        self.window.set_has_more(false);
        self.window.set_loading_more(false);
        let mut rows = rows;
        rows.push(row(6, false));
        self.replace_measured(rows);
        wait(20).await;
        assert_eq!(self.window.get_scroll_offset(), 134.0);
        assert_eq!(self.state.borrow().load_requests, 2);
        self.capture_loading("append-complete")?;

        self.check_prefetch().await;
        self.check_loading_million()?;
        fs::write(
            self.output.join("collections-loading-native.tsv"),
            &self.lines,
        )?;
        Ok(())
    }

    fn capture_loading(&mut self, stage: &str) -> Result<(), Box<dyn Error>> {
        let state = self.state.borrow();
        self.lines.push_str(&format!(
            "{stage}\t{}\t{}\t{}\t{}\n",
            state.model.as_ref().unwrap().len(),
            self.window.get_scroll_offset(),
            self.window.get_realized_count(),
            state.load_requests,
        ));
        self.snapshot(&format!("loading-{stage}"))?;
        Ok(())
    }

    fn scroll_loading(&self, distance: f32) {
        self.send(WindowEvent::PointerScrolled {
            position: LogicalPosition::new(120.0, 72.0),
            delta_x: 0.0,
            delta_y: -distance,
        });
    }

    async fn check_prefetch(&mut self) {
        for width in [320.0, 220.0] {
            self.reset(30, false, Mode::Multiple, Style::Checkbox);
            self.window.set_list_width(width);
            self.window
                .set_load_generation(self.window.get_load_generation() + 1);
            self.window.set_has_more(true);
            self.scroll_loading(883.0); // 159 px remain before the 1,200 px tail.
            wait(30).await;
            assert_eq!(self.window.get_scroll_offset(), 883.0);
            assert_eq!(self.state.borrow().load_requests, 0);
            self.lines.push_str(&format!("prefetch-{width}\t159\t0\n"));
            self.scroll_loading(1.0);
            wait(30).await;
            assert_eq!(self.window.get_scroll_offset(), 884.0);
            assert_eq!(
                self.state.borrow().load_requests,
                1,
                "prefetch at width {width}"
            );
            self.lines.push_str(&format!("prefetch-{width}\t158\t1\n"));

            self.scroll_loading(-884.0);
            self.scroll_loading(884.0);
            wait(30).await;
            assert_eq!(self.state.borrow().load_requests, 1);

            self.window.set_loading_more(true);
            self.window
                .set_load_generation(self.window.get_load_generation() + 1);
            wait(30).await;
            assert_eq!(self.state.borrow().load_requests, 1);
            self.window.set_loading_more(false);
            wait(30).await;
            assert_eq!(self.state.borrow().load_requests, 2);
        }

        self.reset(2, false, Mode::Multiple, Style::Checkbox);
        self.window.set_has_more(true);
        wait(30).await;
        assert_eq!(self.state.borrow().load_requests, 1);
        self.replace_measured((0..3).map(|index| row(index, false)).collect());
        wait(30).await;
        assert_eq!(self.state.borrow().load_requests, 2);
    }

    fn check_loading_million(&self) -> Result<(), Box<dyn Error>> {
        let items = self.reset(1_000_000, false, Mode::Multiple, Style::Checkbox);
        self.window.set_list_width(320.0);
        self.window.set_loading_more(true);
        self.window.set_has_more(true);
        self.snapshot("loading-million-offscreen")?;
        let before = items.reads.get();
        self.window.invoke_scroll_to_row(999_999);
        self.scroll_loading(400.0);
        self.snapshot("loading-million-tail")?;
        let reads = items.reads.get() - before;
        assert!(self.window.get_first_realized() > 999_990);
        assert!(self.window.get_realized_count() <= 6);
        assert!(
            reads < 100,
            "{reads} model reads while showing the append loader"
        );
        assert_eq!(self.state.borrow().geometry_reads.get(), 0);
        assert_eq!(self.state.borrow().load_requests, 0);
        println!(
            "million-row append: {reads} model reads, {} delegates",
            self.window.get_realized_count()
        );
        Ok(())
    }
}
