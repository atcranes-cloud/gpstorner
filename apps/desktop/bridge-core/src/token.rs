const ALPHABET: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/// Random pairing code from an unambiguous alphabet (no 0/O, 1/I).
pub fn make_token(n: usize) -> String {
    let mut buf = vec![0u8; n * 2];
    getrandom::getrandom(&mut buf).expect("OS random source");
    buf.chunks(2).map(|c| { let v = u16::from_le_bytes([c[0], c[1]]) as usize; ALPHABET[v % ALPHABET.len()] as char }).collect()
}

pub fn valid_token(t: &str) -> bool { (6..=32).contains(&t.len()) && t.bytes().all(|b| b.is_ascii_uppercase() || b.is_ascii_digit()) }

/// Constant-time comparison (length is not secret: codes have a fixed public length range).
pub fn ct_eq(a: &str, b: &str) -> bool {
    let (a, b) = (a.as_bytes(), b.as_bytes());
    let mut diff = (a.len() ^ b.len()) as u8 | ((a.len() ^ b.len()) >> 8) as u8;
    for i in 0..64 { diff |= a.get(i).copied().unwrap_or(0) ^ b.get(i).copied().unwrap_or(0); }
    diff == 0 && a.len() <= 64
}
