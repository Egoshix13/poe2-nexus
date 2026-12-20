#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    let args: Vec<std::ffi::OsString> = std::env::args_os().collect();
    if args.get(1).and_then(|s| s.to_str()) == Some("--pob2-headless") {
        let mut utf8_args = Vec::with_capacity(args.len().saturating_sub(2));
        for a in &args[2..] {
            match a.clone().into_string() {
                Ok(s) => utf8_args.push(s),
                Err(_) => std::process::exit(2),
            }
        }
        let code = poe2_nexus_lib::run_pob2_headless_worker(&utf8_args);
        std::process::exit(code);
    }
    poe2_nexus_lib::run();
}
