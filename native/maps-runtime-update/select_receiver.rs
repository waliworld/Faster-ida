// SPDX-License-Identifier: GPL-3.0-or-later
// Validate the installed base and replace this process with exactly one receiver.
#[path = "../waze-on-cluster/daemon/src/sha256.rs"]
mod sha256;

use std::{env, fs, path::Path, process::{self, Command}};
use std::os::unix::process::CommandExt;

const BASE_BYTES: u64 = 646080;
const BASE_SHA256: &str = "4fc5ac2191ba493e34ad50fd13260788d9ea063e495a3864dc164d2e82d2cb10";

fn matches_base(path: &Path) -> bool {
    if !fs::metadata(path).map_or(false, |m| m.is_file() && m.len() == BASE_BYTES) {
        return false;
    }
    fs::read(path).is_ok_and(|data| sha256::sha256_hex(&data) == BASE_SHA256)
}

fn main() {
    let dir = env::var_os("FASTER_MAPS_BASE")
        .unwrap_or_else(|| "/var/opt/waze-on-cluster/current".into());
    let base = Path::new(&dir).join("waze-on-cluster");
    if matches_base(&base) {
        if let Ok(exe) = env::current_exe() {
            let receiver = exe.with_file_name("receiver");
            let error = Command::new(&receiver).args(env::args_os().skip(1)).exec();
            eprintln!("Maps diagnostics receiver could not start ({error}), using the base receiver.");
        }
    }
    let error = Command::new(&base).args(env::args_os().skip(1)).exec();
    eprintln!("Could not start {}: {error}", base.display());
    process::exit(1);
}
