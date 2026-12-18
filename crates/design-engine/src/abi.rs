//! Numeric-only WebAssembly interface. No shared memory, heap or JS dependencies.
// SAFETY: these names are unique in this standalone module. No host symbols are
// imported. Rust 2024 marks fixed linker names as unsafe attributes.
#![allow(unsafe_code, reason = "fixed WebAssembly export names")]
#![allow(clippy::too_many_arguments, reason = "scalar Wasm ABI")]

use super::{Rect, Shape, align, snap};

#[unsafe(export_name = "ls_hit")]
pub extern "C" fn hit(
    x: f64,
    y: f64,
    w: f64,
    h: f64,
    kind: u32,
    angle: f64,
    px: f64,
    py: f64,
    tolerance: f64,
) -> bool {
    let shape = match kind {
        1 => Shape::Ellipse,
        2 | 3 => Shape::Line { flip: kind == 3 },
        _ => Shape::Rectangle,
    };
    Rect { x, y, w, h }.hit(shape, angle, (px, py), tolerance)
}

#[unsafe(export_name = "ls_intersects")]
pub extern "C" fn intersects(
    x: f64,
    y: f64,
    w: f64,
    h: f64,
    bx: f64,
    by: f64,
    bw: f64,
    bh: f64,
) -> bool {
    Rect { x, y, w, h }.intersects(Rect {
        x: bx,
        y: by,
        w: bw,
        h: bh,
    })
}

// Ask for one output component at a time rather than passing raw pointers
// between the browser and Rust. Resizing only touches the active selection.
#[unsafe(export_name = "ls_resize")]
pub extern "C" fn resize(
    x: f64,
    y: f64,
    w: f64,
    h: f64,
    sx: f64,
    sy: f64,
    dx: f64,
    dy: f64,
    angle: f64,
    ratio: bool,
    component: u32,
) -> f64 {
    let rect = Rect { x, y, w, h }.resize((sx, sy), (dx, dy), angle, ratio);
    match component {
        0 => rect.x,
        1 => rect.y,
        2 => rect.w,
        _ => rect.h,
    }
}

#[unsafe(export_name = "ls_snap")]
pub extern "C" fn snap_axis(
    start: f64,
    size: f64,
    target: f64,
    span: f64,
    tolerance: f64,
    guide: bool,
) -> f64 {
    match snap(start, size, target, span, tolerance) {
        Some((_, position)) if guide => position,
        Some((delta, _)) => delta,
        None => f64::NAN,
    }
}

#[unsafe(export_name = "ls_align")]
pub extern "C" fn cross_axis(
    start: f64,
    size: f64,
    child: f64,
    padding: f64,
    alignment: i32,
) -> f64 {
    align(start, size, child, padding, alignment)
}
