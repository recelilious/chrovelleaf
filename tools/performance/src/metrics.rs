use serde::Serialize;

#[derive(Serialize)]
pub struct IntervalSummary {
    count: usize,
    min: Option<f64>,
    p50: Option<f64>,
    p95: Option<f64>,
    p99: Option<f64>,
    max: Option<f64>,
}

pub fn summary(samples: impl Iterator<Item = f64>) -> IntervalSummary {
    let mut samples: Vec<_> = samples.collect();
    samples.sort_unstable_by(f64::total_cmp);
    let count = samples.len();
    let percentile = |percent: usize| {
        samples
            .get((count * percent).div_ceil(100).saturating_sub(1))
            .copied()
    };
    IntervalSummary {
        count,
        min: samples.first().copied(),
        p50: percentile(50),
        p95: percentile(95),
        p99: percentile(99),
        max: samples.last().copied(),
    }
}

#[cfg(test)]
mod tests {
    use super::summary;

    #[test]
    fn percentiles_use_nearest_rank_and_missing_samples_stay_missing() {
        let report = summary([30.0, 10.0, 20.0, 40.0].into_iter());
        assert_eq!(report.p50, Some(20.0));
        assert_eq!(report.p95, Some(40.0));
        assert_eq!(summary(std::iter::empty()).min, None);
    }
}
