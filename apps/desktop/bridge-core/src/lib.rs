//! GPSTorner Bridge core (Rust). Used by the desktop app and the standalone `gpstorner-bridge` binary.
pub mod device;
pub mod drivers;
pub mod exec;
pub mod helper_install;
pub mod server;
pub mod token;

pub use server::{Bridge, Config, VERSION};
