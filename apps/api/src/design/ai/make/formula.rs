//! Validate the browser's arithmetic grammar without evaluating provider text.
use super::{Field, FieldType};

pub(super) fn decimal(s: &str) -> bool {
    let digits = s.strip_prefix(['+', '-']).unwrap_or(s);
    digits.bytes().all(|b| b.is_ascii_digit() || b == b'.')
        && s.parse::<f64>().is_ok_and(|n| n.abs() <= 1e12)
}

pub(super) fn valid(input: &str, fields: &[Field]) -> bool {
    if input.len() > 240 || !input.is_ascii() {
        return false;
    }
    let bytes = input.as_bytes();
    let mut i = 0;
    let mut depth = 0;
    let mut operand = true;
    let mut referenced = false;
    while i < bytes.len() {
        let start = i;
        let token = bytes[i];
        i += 1;
        match (operand, token) {
            (_, b' ') => {}
            // Unary sign, or the start of a new term after a binary operator.
            (_, b'+' | b'-') | (false, b'*' | b'/') => operand = true,
            (true, b'(') if depth < 8 => depth += 1,
            (false, b')') if depth > 0 => depth -= 1,
            (true, b'a'..=b'z') => {
                while i < bytes.len() && bytes[i].is_ascii_alphanumeric() {
                    i += 1
                }
                let id = &input[start..i];
                if !fields
                    .iter()
                    .any(|f| f.id == id && f.kind == FieldType::Number)
                {
                    return false;
                }
                referenced = true;
                operand = false;
            }
            (true, b'0'..=b'9' | b'.') => {
                while i < bytes.len() && (bytes[i].is_ascii_digit() || bytes[i] == b'.') {
                    i += 1
                }
                if !decimal(&input[start..i]) {
                    return false;
                }
                operand = false;
            }
            _ => return false,
        }
    }
    referenced && !operand && depth == 0
}
