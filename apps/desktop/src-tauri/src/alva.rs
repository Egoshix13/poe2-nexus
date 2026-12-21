use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

const DIV_ID: &str = "Metadata/Items/Currency/CurrencyModValues";
const EXA_ID: &str = "Metadata/Items/Currency/CurrencyAddModToRare";
const CHA_ID: &str = "Metadata/Items/Currency/CurrencyRerollRare";

#[derive(Debug, Deserialize)]
struct RawAlvaFile {
    #[serde(default)]
    markets: Vec<RawMarket>,
}

#[derive(Debug, Deserialize)]
pub struct RawMarket {
    league: String,
    market_id: String,
    market_pair: [String; 2],
    #[serde(default)]
    volume_traded: HashMap<String, f64>,
    #[serde(default)]
    lowest_stock: HashMap<String, f64>,
    #[serde(default)]
    highest_stock: HashMap<String, f64>,
    #[serde(default)]
    lowest_ratio: HashMap<String, f64>,
    #[serde(default)]
    highest_ratio: HashMap<String, f64>,
}

#[derive(Debug, Clone, Copy, Serialize)]
pub struct CoreRates {
    #[serde(rename = "exaltedPerDivine")]
    pub exalted_per_divine: f64,
    #[serde(rename = "chaosPerDivine")]
    pub chaos_per_divine: f64,
    #[serde(rename = "exaltedPerChaos")]
    pub exalted_per_chaos: f64,
}

#[derive(Debug, Clone, Serialize)]
pub struct ComputedPairSummary {
    #[serde(rename = "counterItemId")]
    pub counter_item_id: String,
    #[serde(rename = "vwapCounterPerItem")]
    pub vwap_counter_per_item: f64,
    #[serde(rename = "volume1hDivine")]
    pub volume_1h_divine: f64,
    #[serde(rename = "stockItem")]
    pub stock_item: i64,
    #[serde(rename = "stockCounter")]
    pub stock_counter: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct ComputedItemPrice {
    #[serde(rename = "itemId")]
    pub item_id: String,
    #[serde(rename = "priceInDivine")]
    pub price_in_divine: f64,
    #[serde(rename = "priceInExalted")]
    pub price_in_exalted: f64,
    #[serde(rename = "priceInChaos")]
    pub price_in_chaos: f64,
    #[serde(rename = "volume24hDivine")]
    pub volume_24h_divine: f64,
    #[serde(rename = "volume1hDivine")]
    pub volume_1h_divine: f64,
    #[serde(rename = "volumeUnits24h")]
    pub volume_units_24h: f64,
    #[serde(rename = "stockHigh")]
    pub stock_high: i64,
    #[serde(rename = "stockLow")]
    pub stock_low: i64,
    #[serde(rename = "change24hPct")]
    pub change_24h_pct: Option<f64>,
    #[serde(rename = "change7dPct")]
    pub change_7d_pct: Option<f64>,
    #[serde(rename = "pairCount")]
    pub pair_count: usize,
    pub sparkline: Vec<f64>,
    #[serde(rename = "topPairs", skip_serializing_if = "Vec::is_empty")]
    pub top_pairs: Vec<ComputedPairSummary>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ComputedSpread {
    #[serde(rename = "marketId")]
    pub market_id: String,
    #[serde(rename = "itemA")]
    pub item_a: String,
    #[serde(rename = "itemB")]
    pub item_b: String,
    #[serde(rename = "vwapBPerA")]
    pub vwap_b_per_a: f64,
    #[serde(rename = "lowBPerA")]
    pub low_b_per_a: f64,
    #[serde(rename = "highBPerA")]
    pub high_b_per_a: f64,
    #[serde(rename = "spreadPct")]
    pub spread_pct: f64,
    #[serde(rename = "volumeDivine")]
    pub volume_divine: f64,
    #[serde(rename = "minStockA")]
    pub min_stock_a: i64,
    #[serde(rename = "minStockB")]
    pub min_stock_b: i64,
    #[serde(rename = "isOutlierClipped")]
    pub is_outlier_clipped: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct ComputedTriangular {
    pub id: String,
    pub path: [String; 4],
    #[serde(rename = "stepRates")]
    pub step_rates: [f64; 3],
    #[serde(rename = "estimatedProfitPct")]
    pub estimated_profit_pct: f64,
    #[serde(rename = "bottleneckVolumeDivine")]
    pub bottleneck_volume_divine: f64,
    #[serde(rename = "bottleneckStockScore")]
    pub bottleneck_stock_score: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct ComputedOverview {
    pub league: String,
    #[serde(rename = "latestHourTs")]
    pub latest_hour_ts: i64,
    #[serde(rename = "hoursIncluded")]
    pub hours_included: usize,
    #[serde(rename = "coreRates")]
    pub core_rates: CoreRates,
    pub items: Vec<ComputedItemPrice>,
    pub spreads: Vec<ComputedSpread>,
    pub triangular: Vec<ComputedTriangular>,
    pub source: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct ComputedHistoryPoint {
    #[serde(rename = "hourTs")]
    pub hour_ts: i64,
    #[serde(rename = "priceInDivine")]
    pub price_in_divine: f64,
    #[serde(rename = "priceInExalted")]
    pub price_in_exalted: f64,
    #[serde(rename = "priceInChaos")]
    pub price_in_chaos: f64,
    #[serde(rename = "volumeDivine")]
    pub volume_divine: f64,
    #[serde(rename = "volumeUnits")]
    pub volume_units: f64,
    #[serde(rename = "stockHigh")]
    pub stock_high: i64,
}

struct HourlyPricedItem {
    price_in_divine: f64,
    volume_divine: f64,
    volume_units: f64,
    stock_high: i64,
    stock_low: i64,
    pair_count: usize,
}

fn safe_ratio(num: Option<&f64>, den: Option<&f64>) -> Option<f64> {
    let n = *num?;
    let d = *den?;
    if n > 0.0 && d > 0.0 && n.is_finite() && d.is_finite() {
        Some(n / d)
    } else {
        None
    }
}

fn positive_finite(val: f64) -> Option<f64> {
    if val.is_finite() && val > 0.0 {
        Some(val)
    } else {
        None
    }
}

fn compute_core_rates(markets: &[RawMarket]) -> CoreRates {
    let mut exa_per_div: Option<f64> = None;
    let mut cha_per_div: Option<f64> = None;
    let mut exa_per_cha: Option<f64> = None;

    for m in markets {
        let a = m.market_pair[0].as_str();
        let b = m.market_pair[1].as_str();
        let va = m.volume_traded.get(a).copied().unwrap_or(0.0);
        let vb = m.volume_traded.get(b).copied().unwrap_or(0.0);
        if !va.is_finite() || !vb.is_finite() || va <= 0.0 || vb <= 0.0 {
            continue;
        }
        if (a == DIV_ID && b == EXA_ID) || (a == EXA_ID && b == DIV_ID) {
            let ratio = if a == DIV_ID { vb / va } else { va / vb };
            if let Some(r) = positive_finite(ratio) {
                exa_per_div = Some(r);
            }
        } else if (a == DIV_ID && b == CHA_ID) || (a == CHA_ID && b == DIV_ID) {
            let ratio = if a == DIV_ID { vb / va } else { va / vb };
            if let Some(r) = positive_finite(ratio) {
                cha_per_div = Some(r);
            }
        } else if (a == CHA_ID && b == EXA_ID) || (a == EXA_ID && b == CHA_ID) {
            let ratio = if a == CHA_ID { vb / va } else { va / vb };
            if let Some(r) = positive_finite(ratio) {
                exa_per_cha = Some(r);
            }
        }
    }

    if exa_per_div.is_none() {
        if let (Some(cd), Some(ec)) = (cha_per_div, exa_per_cha) {
            exa_per_div = positive_finite(cd * ec);
        }
    }
    if cha_per_div.is_none() {
        if let (Some(ed), Some(ec)) = (exa_per_div, exa_per_cha) {
            cha_per_div = positive_finite(ed / ec);
        }
    }
    if exa_per_cha.is_none() {
        if let (Some(ed), Some(cd)) = (exa_per_div, cha_per_div) {
            exa_per_cha = positive_finite(ed / cd);
        }
    }

    CoreRates {
        exalted_per_divine: exa_per_div.unwrap_or(200.0),
        chaos_per_divine: cha_per_div.unwrap_or(25.0),
        exalted_per_chaos: exa_per_cha.unwrap_or(8.0),
    }
}

fn price_items_for_hour(
    markets: &[RawMarket],
    core: CoreRates,
) -> HashMap<String, HourlyPricedItem> {
    let mut anchors: HashMap<&str, f64> = HashMap::new();
    anchors.insert(DIV_ID, 1.0);
    anchors.insert(CHA_ID, 1.0 / core.chaos_per_divine);
    anchors.insert(EXA_ID, 1.0 / core.exalted_per_divine);

    #[derive(Default)]
    struct Acc {
        weighted_price_sum: f64,
        weight_sum: f64,
        volume_divine: f64,
        volume_units: f64,
        stock_high: i64,
        stock_low: i64,
        pair_count: usize,
    }

    let mut acc_map: HashMap<String, Acc> = HashMap::new();

    for m in markets {
        let a = &m.market_pair[0];
        let b = &m.market_pair[1];
        let va = m.volume_traded.get(a).copied().unwrap_or(0.0);
        let vb = m.volume_traded.get(b).copied().unwrap_or(0.0);
        let sha = m.highest_stock.get(a).copied().unwrap_or(0.0) as i64;
        let shb = m.highest_stock.get(b).copied().unwrap_or(0.0) as i64;
        let sla = m.lowest_stock.get(a).copied().unwrap_or(0.0) as i64;
        let slb = m.lowest_stock.get(b).copied().unwrap_or(0.0) as i64;

        {
            let ra = acc_map.entry(a.clone()).or_default();
            ra.pair_count += 1;
            ra.stock_high = ra.stock_high.max(sha);
            ra.stock_low = ra.stock_low.max(sla);
        }
        {
            let rb = acc_map.entry(b.clone()).or_default();
            rb.pair_count += 1;
            rb.stock_high = rb.stock_high.max(shb);
            rb.stock_low = rb.stock_low.max(slb);
        }

        if !va.is_finite() || !vb.is_finite() || va <= 0.0 || vb <= 0.0 {
            continue;
        }

        acc_map.get_mut(a).unwrap().volume_units += va;
        acc_map.get_mut(b).unwrap().volume_units += vb;

        let anchor_a = anchors.get(a.as_str()).copied();
        let anchor_b = anchors.get(b.as_str()).copied();

        if let Some(ab) = anchor_b {
            let div_vol = vb * ab;
            let unit_price_div = (vb / va) * ab;
            if !div_vol.is_finite() || !unit_price_div.is_finite() || div_vol <= 0.0 {
                continue;
            }
            let ra = acc_map.get_mut(a).unwrap();
            ra.weighted_price_sum += unit_price_div * div_vol;
            ra.weight_sum += div_vol;
            ra.volume_divine += div_vol;

            let rb = acc_map.get_mut(b).unwrap();
            if let Some(aa) = anchor_a {
                let side_a_div = va * aa;
                if side_a_div.is_finite() && side_a_div > 0.0 {
                    rb.volume_divine += side_a_div;
                }
            } else {
                rb.volume_divine += div_vol;
            }
        } else if let Some(aa) = anchor_a {
            let div_vol = va * aa;
            let unit_price_div = (va / vb) * aa;
            if !div_vol.is_finite() || !unit_price_div.is_finite() || div_vol <= 0.0 {
                continue;
            }
            let rb = acc_map.get_mut(b).unwrap();
            rb.weighted_price_sum += unit_price_div * div_vol;
            rb.weight_sum += div_vol;
            rb.volume_divine += div_vol;
            acc_map.get_mut(a).unwrap().volume_divine += div_vol;
        }
    }

    let mut out = HashMap::new();
    for (&aid, &aprice) in &anchors {
        let r = acc_map.remove(aid).unwrap_or_default();
        out.insert(
            aid.to_string(),
            HourlyPricedItem {
                price_in_divine: aprice,
                volume_divine: r.volume_divine,
                volume_units: r.volume_units,
                stock_high: r.stock_high,
                stock_low: r.stock_low,
                pair_count: r.pair_count,
            },
        );
    }

    for (id, r) in acc_map {
        if r.weight_sum > 0.0 {
            out.insert(
                id,
                HourlyPricedItem {
                    price_in_divine: r.weighted_price_sum / r.weight_sum,
                    volume_divine: r.volume_divine,
                    volume_units: r.volume_units,
                    stock_high: r.stock_high,
                    stock_low: r.stock_low,
                    pair_count: r.pair_count,
                },
            );
        }
    }

    out
}

fn scan_spreads(
    markets: &[RawMarket],
    priced: &HashMap<String, HourlyPricedItem>,
) -> Vec<ComputedSpread> {
    let mut out = Vec::new();
    for m in markets {
        let a = &m.market_pair[0];
        let b = &m.market_pair[1];
        let va = m.volume_traded.get(a).copied().unwrap_or(0.0);
        let vb = m.volume_traded.get(b).copied().unwrap_or(0.0);
        if va <= 0.0 || vb <= 0.0 {
            continue;
        }
        let min_sa = m.lowest_stock.get(a).copied().unwrap_or(0.0) as i64;
        let min_sb = m.lowest_stock.get(b).copied().unwrap_or(0.0) as i64;
        if min_sa < 5 || min_sb < 5 {
            continue;
        }
        let vol_div = priced
            .get(a)
            .map(|p| va * p.price_in_divine)
            .or_else(|| priced.get(b).map(|p| vb * p.price_in_divine))
            .unwrap_or(0.0);
        if vol_div < 5.0 {
            continue;
        }

        let vwap = vb / va;
        let Some(r1) = safe_ratio(m.lowest_ratio.get(b), m.lowest_ratio.get(a)) else {
            continue;
        };
        let Some(r2) = safe_ratio(m.highest_ratio.get(b), m.highest_ratio.get(a)) else {
            continue;
        };
        let mut low = r1.min(r2);
        let mut high = r1.max(r2);
        let mut clipped = false;

        if low < vwap / 2.5 {
            low = vwap / 2.5;
            clipped = true;
        }
        if high > vwap * 2.5 {
            high = vwap * 2.5;
            clipped = true;
        }
        if low <= 0.0 || high <= low {
            continue;
        }
        let spread_pct = ((high - low) / low) * 100.0;
        if spread_pct < 2.0 {
            continue;
        }

        out.push(ComputedSpread {
            market_id: m.market_id.clone(),
            item_a: a.clone(),
            item_b: b.clone(),
            vwap_b_per_a: vwap,
            low_b_per_a: low,
            high_b_per_a: high,
            spread_pct,
            volume_divine: vol_div,
            min_stock_a: min_sa,
            min_stock_b: min_sb,
            is_outlier_clipped: clipped,
        });
    }

    out.sort_by(|x, y| {
        let sx = x.spread_pct * (1.0 + x.volume_divine).log10();
        let sy = y.spread_pct * (1.0 + y.volume_divine).log10();
        sy.partial_cmp(&sx).unwrap_or(std::cmp::Ordering::Equal)
    });
    out.truncate(60);
    out
}

fn scan_triangular(
    markets: &[RawMarket],
    priced: &HashMap<String, HourlyPricedItem>,
) -> Vec<ComputedTriangular> {
    struct Edge {
        to: String,
        rate: f64,
        vol_div: f64,
        stock_to: i64,
    }

    let mut adj: HashMap<String, HashMap<String, Edge>> = HashMap::new();
    for m in markets {
        let a = &m.market_pair[0];
        let b = &m.market_pair[1];
        let va = m.volume_traded.get(a).copied().unwrap_or(0.0);
        let vb = m.volume_traded.get(b).copied().unwrap_or(0.0);
        if va < 2.0 || vb < 2.0 {
            continue;
        }
        let vol_div = priced
            .get(a)
            .map(|p| va * p.price_in_divine)
            .or_else(|| priced.get(b).map(|p| vb * p.price_in_divine))
            .unwrap_or(0.0);
        if vol_div < 10.0 {
            continue;
        }
        let sa = m.lowest_stock.get(a).copied().unwrap_or(0.0) as i64;
        let sb = m.lowest_stock.get(b).copied().unwrap_or(0.0) as i64;
        if sa < 2 || sb < 2 {
            continue;
        }

        adj.entry(a.clone()).or_default().insert(
            b.clone(),
            Edge {
                to: b.clone(),
                rate: vb / va,
                vol_div,
                stock_to: sb,
            },
        );
        adj.entry(b.clone()).or_default().insert(
            a.clone(),
            Edge {
                to: a.clone(),
                rate: va / vb,
                vol_div,
                stock_to: sa,
            },
        );
    }

    let bases = [DIV_ID, CHA_ID, EXA_ID];
    let mut seen_cycles: HashSet<String> = HashSet::new();
    let mut out = Vec::new();

    for &base in &bases {
        let Some(leg1_map) = adj.get(base) else {
            continue;
        };
        for l1 in leg1_map.values() {
            if l1.to == base {
                continue;
            }
            let Some(leg2_map) = adj.get(&l1.to) else {
                continue;
            };
            for l2 in leg2_map.values() {
                if l2.to == base || l2.to == l1.to {
                    continue;
                }
                let Some(leg3_map) = adj.get(&l2.to) else {
                    continue;
                };
                let Some(l3) = leg3_map.get(base) else {
                    continue;
                };

                let prod = l1.rate * l2.rate * l3.rate;
                let profit_pct = (prod - 1.0) * 100.0;
                if !(1.5..=60.0).contains(&profit_pct) {
                    continue;
                }

                // Canonical cycle key deduplicating cyclic rotations (A->B->C->A == B->C->A->B)
                let nodes = [base, l1.to.as_str(), l2.to.as_str()];
                let min_pos = if nodes[1] < nodes[0] && nodes[1] <= nodes[2] {
                    1
                } else if nodes[2] < nodes[0] && nodes[2] < nodes[1] {
                    2
                } else {
                    0
                };
                let canonical = format!(
                    "{}->{}->{}",
                    nodes[min_pos],
                    nodes[(min_pos + 1) % 3],
                    nodes[(min_pos + 2) % 3]
                );
                if !seen_cycles.insert(canonical) {
                    continue;
                }

                let min_vol = l1.vol_div.min(l2.vol_div).min(l3.vol_div);
                let min_stock = l1.stock_to.min(l2.stock_to).min(l3.stock_to);
                out.push(ComputedTriangular {
                    id: format!("{}->{}->{}->{}", base, l1.to, l2.to, base),
                    path: [
                        base.to_string(),
                        l1.to.clone(),
                        l2.to.clone(),
                        base.to_string(),
                    ],
                    step_rates: [l1.rate, l2.rate, l3.rate],
                    estimated_profit_pct: profit_pct,
                    bottleneck_volume_divine: min_vol,
                    bottleneck_stock_score: min_stock,
                });
            }
        }
    }

    out.sort_by(|a, b| {
        let sa = a.estimated_profit_pct * (1.0 + a.bottleneck_volume_divine).log10();
        let sb = b.estimated_profit_pct * (1.0 + b.bottleneck_volume_divine).log10();
        sb.partial_cmp(&sa).unwrap_or(std::cmp::Ordering::Equal)
    });
    out.truncate(40);
    out
}

/// Parses a single Alva raw JSON hour and retains ONLY markets for `league`, allowing the caller
/// to immediately drop the multi-MB raw JSON string before loading the next hour.
pub fn parse_hour_markets_for_league(league: &str, json_str: &str) -> Vec<RawMarket> {
    let Ok(file) = serde_json::from_str::<RawAlvaFile>(json_str) else {
        return Vec::new();
    };
    file.markets
        .into_iter()
        .filter(|m| m.league == league)
        .collect()
}

/// Extracts a single history point for `item_id` from one raw Alva hour JSON, discarding the raw string immediately.
pub fn extract_item_history_point(
    league: &str,
    item_id: &str,
    hour_ts: i64,
    json_str: &str,
) -> Option<ComputedHistoryPoint> {
    let file = serde_json::from_str::<RawAlvaFile>(json_str).ok()?;
    let is_core = |id: &str| id == DIV_ID || id == EXA_ID || id == CHA_ID;
    let markets: Vec<RawMarket> = file
        .markets
        .into_iter()
        .filter(|m| {
            if m.league != league {
                return false;
            }
            let a = m.market_pair[0].as_str();
            let b = m.market_pair[1].as_str();
            a == item_id || b == item_id || (is_core(a) && is_core(b))
        })
        .collect();
    if markets.is_empty() {
        return None;
    }
    let core = compute_core_rates(&markets);
    let priced = price_items_for_hour(&markets, core);
    let rec = priced.get(item_id)?;
    Some(ComputedHistoryPoint {
        hour_ts,
        price_in_divine: rec.price_in_divine,
        price_in_exalted: rec.price_in_divine * core.exalted_per_divine,
        price_in_chaos: rec.price_in_divine * core.chaos_per_divine,
        volume_divine: rec.volume_divine,
        volume_units: rec.volume_units,
        stock_high: rec.stock_high,
    })
}

pub fn aggregate_overview_from_parsed(
    league: &str,
    mut parsed_hours: Vec<(i64, Vec<RawMarket>)>,
) -> ComputedOverview {
    parsed_hours.sort_by_key(|(h, _)| *h);
    parsed_hours.dedup_by_key(|(h, _)| *h);

    if parsed_hours.is_empty() {
        return ComputedOverview {
            league: league.to_string(),
            latest_hour_ts: 0,
            hours_included: 0,
            core_rates: CoreRates {
                exalted_per_divine: 200.0,
                chaos_per_divine: 25.0,
                exalted_per_chaos: 8.0,
            },
            items: Vec::new(),
            spreads: Vec::new(),
            triangular: Vec::new(),
            source: "direct".to_string(),
        };
    }

    let mut hourly_priced: Vec<(i64, CoreRates, HashMap<String, HourlyPricedItem>)> =
        Vec::with_capacity(parsed_hours.len());
    for (hour_ts, markets) in &parsed_hours {
        let core = compute_core_rates(markets);
        let priced = price_items_for_hour(markets, core);
        hourly_priced.push((*hour_ts, core, priced));
    }

    let (latest_hour_ts, latest_markets) = parsed_hours.last().unwrap();
    let latest_hour_ts = *latest_hour_ts;
    let (_, latest_core, latest_priced) = hourly_priced.last().unwrap();
    let latest_core = *latest_core;

    let cutoff_24h = latest_hour_ts - 24 * 3600;
    let cutoff_7d = latest_hour_ts - 7 * 24 * 3600;

    let mut all_ids: HashSet<String> = HashSet::new();
    for (_, _, priced) in &hourly_priced {
        for id in priced.keys() {
            all_ids.insert(id.clone());
        }
    }

    // Build top 6 active pairs per item from the latest hour
    let mut top_pairs_map: HashMap<String, Vec<ComputedPairSummary>> = HashMap::new();
    for m in latest_markets {
        let a = &m.market_pair[0];
        let b = &m.market_pair[1];
        let va = m.volume_traded.get(a).copied().unwrap_or(0.0);
        let vb = m.volume_traded.get(b).copied().unwrap_or(0.0);
        if !va.is_finite() || !vb.is_finite() || va <= 0.0 || vb <= 0.0 {
            continue;
        }
        let vol_div = latest_priced
            .get(a)
            .map(|p| va * p.price_in_divine)
            .or_else(|| latest_priced.get(b).map(|p| vb * p.price_in_divine))
            .unwrap_or(0.0);
        let sa = m.highest_stock.get(a).copied().unwrap_or(0.0) as i64;
        let sb = m.highest_stock.get(b).copied().unwrap_or(0.0) as i64;

        top_pairs_map
            .entry(a.clone())
            .or_default()
            .push(ComputedPairSummary {
                counter_item_id: b.clone(),
                vwap_counter_per_item: vb / va,
                volume_1h_divine: vol_div,
                stock_item: sa,
                stock_counter: sb,
            });
        top_pairs_map
            .entry(b.clone())
            .or_default()
            .push(ComputedPairSummary {
                counter_item_id: a.clone(),
                vwap_counter_per_item: va / vb,
                volume_1h_divine: vol_div,
                stock_item: sb,
                stock_counter: sa,
            });
    }
    for list in top_pairs_map.values_mut() {
        list.sort_by(|x, y| {
            y.volume_1h_divine
                .partial_cmp(&x.volume_1h_divine)
                .unwrap_or(std::cmp::Ordering::Equal)
        });
        list.truncate(6);
    }

    let mut items = Vec::with_capacity(all_ids.len());
    for item_id in all_ids {
        let now_rec = latest_priced.get(&item_id);
        let mut vol_24h_div = 0.0;
        let mut vol_units_24h = 0.0;
        let mut first_24h: Option<f64> = None;
        let mut first_7d: Option<f64> = None;
        let mut first_7d_ts: Option<i64> = None;
        let mut obs_7d_count = 0usize;
        let mut last_seen: Option<f64> = None;
        let mut last_sh = 0i64;
        let mut last_sl = 0i64;
        let mut last_pairs = 0usize;
        let mut sparkline = Vec::new();

        for (h_ts, _, priced) in &hourly_priced {
            let Some(rec) = priced.get(&item_id) else {
                continue;
            };
            last_seen = Some(rec.price_in_divine);
            last_sh = rec.stock_high;
            last_sl = rec.stock_low;
            last_pairs = rec.pair_count;
            if *h_ts >= cutoff_7d {
                obs_7d_count += 1;
                if first_7d.is_none() {
                    first_7d = Some(rec.price_in_divine);
                    first_7d_ts = Some(*h_ts);
                }
            }
            // Strict 24-hour window (> cutoff_24h includes exactly 24 hourly buckets, not 25)
            if *h_ts > cutoff_24h {
                vol_24h_div += rec.volume_divine;
                vol_units_24h += rec.volume_units;
                if first_24h.is_none() {
                    first_24h = Some(rec.price_in_divine);
                }
                sparkline.push(rec.price_in_divine);
            }
        }

        let Some(price_div) = now_rec.map(|r| r.price_in_divine).or(last_seen) else {
            continue;
        };

        let change_24h_pct = match first_24h {
            Some(f) if f > 0.0 && sparkline.len() >= 2 => Some(((price_div - f) / f) * 100.0),
            _ => None,
        };
        let change_7d_pct = match (first_7d, first_7d_ts) {
            (Some(f), Some(ts))
                if f > 0.0 && obs_7d_count >= 2 && ts <= latest_hour_ts - 48 * 3600 =>
            {
                Some(((price_div - f) / f) * 100.0)
            }
            _ => None,
        };

        let top_pairs = top_pairs_map.remove(&item_id).unwrap_or_default();
        items.push(ComputedItemPrice {
            item_id,
            price_in_divine: price_div,
            price_in_exalted: price_div * latest_core.exalted_per_divine,
            price_in_chaos: price_div * latest_core.chaos_per_divine,
            volume_24h_divine: vol_24h_div,
            volume_1h_divine: now_rec.map(|r| r.volume_divine).unwrap_or(0.0),
            volume_units_24h: vol_units_24h,
            stock_high: now_rec.map(|r| r.stock_high).unwrap_or(last_sh),
            stock_low: now_rec.map(|r| r.stock_low).unwrap_or(last_sl),
            change_24h_pct,
            change_7d_pct,
            pair_count: now_rec.map(|r| r.pair_count).unwrap_or(last_pairs),
            sparkline,
            top_pairs,
        });
    }

    items.sort_by(|a, b| {
        b.volume_24h_divine
            .partial_cmp(&a.volume_24h_divine)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then_with(|| {
                b.price_in_divine
                    .partial_cmp(&a.price_in_divine)
                    .unwrap_or(std::cmp::Ordering::Equal)
            })
    });

    let spreads = scan_spreads(latest_markets, latest_priced);
    let triangular = scan_triangular(latest_markets, latest_priced);

    ComputedOverview {
        league: league.to_string(),
        latest_hour_ts,
        hours_included: parsed_hours.len(),
        core_rates: latest_core,
        items,
        spreads,
        triangular,
        source: "direct".to_string(),
    }
}

#[cfg(test)]
pub fn aggregate_overview(
    league: &str,
    raw_hours: &[(i64, String)],
) -> ComputedOverview {
    let mut parsed_hours: Vec<(i64, Vec<RawMarket>)> = Vec::new();
    for (hour_ts, json_str) in raw_hours {
        let filtered = parse_hour_markets_for_league(league, json_str);
        if !filtered.is_empty() {
            parsed_hours.push((*hour_ts, filtered));
        }
    }
    aggregate_overview_from_parsed(league, parsed_hours)
}

#[cfg(test)]
pub fn extract_item_history(
    league: &str,
    item_id: &str,
    raw_hours: &[(i64, String)],
) -> Vec<ComputedHistoryPoint> {
    let mut points = Vec::new();
    let mut sorted_hours: Vec<&(i64, String)> = raw_hours.iter().collect();
    sorted_hours.sort_by_key(|(h, _)| *h);

    for (hour_ts, json_str) in sorted_hours {
        if let Some(pt) = extract_item_history_point(league, item_id, *hour_ts, json_str) {
            points.push(pt);
        }
    }
    points
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn native_alva_aggregates_vwap_top_pairs_and_deduped_triangular() {
        let raw = serde_json::json!({
            "markets": [
                {
                    "league": "Conquerors of Wraeclast",
                    "market_id": format!("{DIV_ID}|{EXA_ID}"),
                    "market_pair": [DIV_ID, EXA_ID],
                    "volume_traded": { DIV_ID: 1000.0, EXA_ID: 200000.0 },
                    "lowest_stock": { DIV_ID: 200.0, EXA_ID: 50000.0 },
                    "highest_stock": { DIV_ID: 400.0, EXA_ID: 80000.0 },
                    "lowest_ratio": { DIV_ID: 1.0, EXA_ID: 220.0 },
                    "highest_ratio": { DIV_ID: 1.0, EXA_ID: 1.0 }
                },
                {
                    "league": "Conquerors of Wraeclast",
                    "market_id": format!("{CHA_ID}|{DIV_ID}"),
                    "market_pair": [CHA_ID, DIV_ID],
                    "volume_traded": { CHA_ID: 25000.0, DIV_ID: 1000.0 },
                    "lowest_stock": { CHA_ID: 5000.0, DIV_ID: 200.0 },
                    "highest_stock": { CHA_ID: 8000.0, DIV_ID: 400.0 },
                    "lowest_ratio": { CHA_ID: 24.0, DIV_ID: 1.0 },
                    "highest_ratio": { CHA_ID: 27.0, DIV_ID: 1.0 }
                },
                {
                    "league": "Conquerors of Wraeclast",
                    "market_id": format!("{CHA_ID}|{EXA_ID}"),
                    "market_pair": [CHA_ID, EXA_ID],
                    "volume_traded": { CHA_ID: 10000.0, EXA_ID: 88000.0 },
                    "lowest_stock": { CHA_ID: 2000.0, EXA_ID: 20000.0 },
                    "highest_stock": { CHA_ID: 4000.0, EXA_ID: 40000.0 },
                    "lowest_ratio": { CHA_ID: 1.0, EXA_ID: 9.0 },
                    "highest_ratio": { CHA_ID: 1.0, EXA_ID: 8.0 }
                }
            ]
        })
        .to_string();

        let ov = aggregate_overview("Conquerors of Wraeclast", &[(1797501600, raw.clone())]);
        assert_eq!(ov.core_rates.exalted_per_divine, 200.0);
        assert_eq!(ov.core_rates.chaos_per_divine, 25.0);
        assert_eq!(ov.triangular.len(), 1);
        assert!((ov.triangular[0].estimated_profit_pct - 10.0).abs() < 0.1);

        let div_item = ov.items.iter().find(|i| i.item_id == DIV_ID).unwrap();
        assert_eq!(div_item.top_pairs.len(), 2);

        let div_exa_spread = ov
            .spreads
            .iter()
            .find(|s| s.market_id == format!("{DIV_ID}|{EXA_ID}"))
            .unwrap();
        assert!(div_exa_spread.is_outlier_clipped);

        let hist = extract_item_history("Conquerors of Wraeclast", DIV_ID, &[(1797501600, raw)]);
        assert_eq!(hist.len(), 1);
        assert_eq!(hist[0].price_in_exalted, 200.0);
    }
}
