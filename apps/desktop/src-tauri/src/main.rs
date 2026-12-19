#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if args.get(1).map(|s| s.as_str()) == Some("--pob2-headless") {
        let code = poe2_nexus_lib::run_pob2_headless_worker(&args[2..]);
        std::process::exit(code);
    }
    poe2_nexus_lib::run();
}
