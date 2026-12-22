// SPDX-License-Identifier: Apache-2.0

//! Measure the real Slint menu callbacks without a compositor.
use crate::{MenuLogic, MenuMovement, MenuProbe, MenuRow, MenuRowKind};
use serde_json::json;
use slint::{ComponentHandle, Model, ModelRc, ModelTracker, VecModel};
use std::{cell::Cell, hint::black_box, rc::Rc, time::Instant};

#[derive(Default)]
struct Probe {
    rows: VecModel<MenuRow>,
    reads: Cell<usize>,
}

impl Model for Probe {
    type Data = MenuRow;
    fn row_count(&self) -> usize {
        self.rows.row_count()
    }
    fn row_data(&self, index: usize) -> Option<Self::Data> {
        self.reads.set(self.reads.get() + 1);
        self.rows.row_data(index)
    }
    fn model_tracker(&self) -> &dyn ModelTracker {
        self.rows.model_tracker()
    }
}

fn row(key: &str, label: &str) -> MenuRow {
    MenuRow {
        key: key.into(),
        label: label.into(),
        enabled: true,
        ..MenuRow::default()
    }
}

fn verify(fixture: &MenuProbe) {
    let model = Rc::new(Probe {
        rows: VecModel::from(vec![
            MenuRow {
                kind: MenuRowKind::Section,
                ..row("section", "Section")
            },
            row("duplicate", "First"),
            MenuRow {
                parent_key: "branch".into(),
                ..row("duplicate", "Nested")
            },
            MenuRow {
                enabled: false,
                ..row("duplicate", "Last")
            },
        ]),
        ..Probe::default()
    });
    fixture.set_rows(ModelRc::from(model.clone()));
    let visible = fixture.get_matching();
    assert_eq!(model.reads.get(), 4);
    assert_eq!(visible.row_count(), 3);
    assert_eq!(visible.row_data(1).unwrap().label, "First");
    assert_eq!(visible.row_data(2).unwrap().label, "Last");
    assert!(!visible.row_data(2).unwrap().enabled);
    let logic = fixture.global::<MenuLogic>();
    assert_eq!(logic.invoke_index_of(visible, "duplicate".into()), 1);
    assert_eq!(fixture.get_duplicate_index(), 1);
    assert_eq!(model.reads.get(), 4);
    model.rows.set_row_data(1, row("replacement", "Changed"));
    assert_eq!(fixture.get_duplicate_index(), 2);
    assert_eq!(fixture.get_matching().row_data(1).unwrap().label, "Changed");
    fixture.set_query("last".into());
    let visible = fixture.get_matching();
    assert_eq!(visible.row_count(), 2);
    assert_eq!(visible.row_data(0).unwrap().label, "Section");
    assert_eq!(visible.row_data(1).unwrap().label, "Last");
    // A filtered-out key must still be indexed in the source. A pending
    // header must disappear when the final match leaves the model.
    model.rows.insert(1, row("duplicate", "Hidden"));
    assert_eq!(fixture.get_matching().row_count(), 2);
    assert_eq!(fixture.get_duplicate_index(), 1);
    model.rows.remove(4);
    assert_eq!(fixture.get_matching().row_count(), 0);
    assert_eq!(visible.row_data(1).unwrap().label, "Last");
    fixture.set_query("".into());
    assert_eq!(fixture.get_matching().row_count(), 3);
}

#[test]
fn menu_projections_follow_same_model_edits() {
    crate::paint::install_offscreen().unwrap();
    let ui = MenuProbe::new().unwrap();
    chrovelleaf::install_menu_logic!(ui.global::<MenuLogic>());
    verify(&ui);
}

pub fn run() -> Result<(), Box<dyn std::error::Error>> {
    crate::paint::install_offscreen()?;
    let ui = MenuProbe::new()?;
    chrovelleaf::install_menu_logic!(ui.global::<MenuLogic>());
    verify(&ui);
    let logic = ui.global::<MenuLogic>();
    let mut reports = Vec::new();
    for (dataset, count, query, expected, repetitions) in [
        ("files", 6, "f", 6, 1000),
        ("files", 10000, "", 10000, 8),
        ("files", 10000, "file", 10000, 8),
        ("files", 10000, "0009999", 1, 8),
        ("files", 10000, "zip", 0, 8),
        ("hex", 10000, "zip", 0, 3),
        ("hex", 10000, "0000000z", 0, 3),
        ("zh-files", 6, "文", 6, 1000),
        ("zh-files", 10000, "文件", 10000, 3),
        ("zh-files", 10000, "报告", 0, 3),
        ("zh-files", 10000, "9999", 1, 3),
        ("zh-files", 10000, "zip", 0, 3),
    ] {
        let locale = if dataset == "zh-files" {
            "zh-CN"
        } else {
            "en-US"
        };
        let rows = ModelRc::new(VecModel::from(
            (0..count)
                .map(|i| {
                    let label = if dataset == "hex" {
                        format!("{:016x}", (i as u64).wrapping_mul(0x9e37_79b9_7f4a_7c15))
                    } else if dataset == "zh-files" {
                        format!("文件 {i:07} 合同副本.txt")
                    } else {
                        format!("File {i:07}.txt")
                    };
                    row(&label, &label)
                })
                .collect::<Vec<_>>(),
        ));
        let filter = || {
            logic.invoke_default_visible_rows_in_locale(
                rows.clone(),
                "".into(),
                query.into(),
                locale.into(),
            )
        };
        // Keep the source index alive as a panel does across successive edits.
        let first = filter();
        assert_eq!(first.row_count(), expected);
        let timings = (0..11).map(|_| {
            let now = Instant::now();
            for _ in 0..repetitions {
                black_box(filter());
            }
            now.elapsed().as_secs_f64() * 1e6 / f64::from(repetitions)
        });
        reports.push(json!({
            "dataset":dataset,"locale":locale,"rows":count,"query":query,
            "matches":expected,"us_per_filter":crate::metrics::summary(timings)
        }));
        drop(first);
    }
    println!("{}", serde_json::to_string(&reports)?);
    Ok(())
}
