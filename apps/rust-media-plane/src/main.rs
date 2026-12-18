//! `ferni-media-plane` standalone Unix Domain Socket media sidecar binary.
//!
//! Usage:
//!   ferni-media-plane --socket /tmp/ferni-media.sock [--sample-rate 24000] [--channels 1]

use ferni_media_plane::{serve_binary_stdio, serve_stdio, serve_unix_socket};
use std::path::PathBuf;

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let mut socket_path: Option<PathBuf> = None;
    let mut use_stdio = false;
    let mut use_binary = false;
    let mut sample_rate = 24_000u32;
    let mut channels = 1u32;

    let mut i = 1;
    while i < args.len() {
        match args[i].as_str() {
            "--stdio" => {
                use_stdio = true;
                i += 1;
            }
            "--binary" => {
                use_binary = true;
                i += 1;
            }
            "--socket" if i + 1 < args.len() => {
                socket_path = Some(PathBuf::from(&args[i + 1]));
                i += 2;
            }
            "--sample-rate" if i + 1 < args.len() => {
                sample_rate = args[i + 1].parse().unwrap_or(24_000);
                i += 2;
            }
            "--channels" if i + 1 < args.len() => {
                channels = args[i + 1].parse().unwrap_or(1);
                i += 2;
            }
            _ => i += 1,
        }
    }

    let res = if use_binary {
        serve_binary_stdio(sample_rate, channels)
    } else if use_stdio {
        serve_stdio(sample_rate, channels)
    } else {
        let path = socket_path.unwrap_or_else(|| PathBuf::from("/tmp/ferni-media-plane.sock"));
        serve_unix_socket(&path, sample_rate, channels)
    };
    if let Err(err) = res {
        eprintln!("ferni-media-plane error: {err}");
        std::process::exit(1);
    }
}
