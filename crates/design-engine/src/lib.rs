//! Canvas geometry in world coordinates, independent of DOM, zoom and device scale.
//! Positive rotations are clockwise in the screen's y-down coordinate system.
#![deny(unsafe_code)]

#[cfg(target_arch = "wasm32")]
mod abi;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

#[derive(Clone, Copy, Debug)]
pub enum Shape {
    Rectangle,
    Ellipse,
    Line { flip: bool },
}

type Point = (f64, f64);

fn rotate((x, y): Point, degrees: f64) -> Point {
    match degrees.rem_euclid(360.0) {
        0.0 => (x, y),
        90.0 => (-y, x),
        180.0 => (-x, -y),
        270.0 => (y, -x),
        _ => {
            let (sin, cos) = degrees.to_radians().sin_cos();
            (cos * x - sin * y, sin * x + cos * y)
        }
    }
}

impl Rect {
    /// Test a point in the layer's local axes. Tolerance is already in world units.
    pub fn hit(self, shape: Shape, angle: f64, point: Point, tolerance: f64) -> bool {
        let (rx, ry) = (self.w / 2.0, self.h / 2.0);
        let (x, y) = rotate((point.0 - self.x - rx, point.1 - self.y - ry), -angle);
        let t = tolerance.max(0.0) + 1e-9;
        match shape {
            Shape::Rectangle => x.abs() <= rx + t && y.abs() <= ry + t,
            Shape::Ellipse => (x / (rx + t)).powi(2) + (y / (ry + t)).powi(2) <= 1.0,
            Shape::Line { flip } => {
                // Project onto the finite segment, including its rounded ends.
                let ry = if flip { -ry } else { ry };
                let length_sq = rx * rx + ry * ry;
                let u = if length_sq == 0.0 {
                    0.0
                } else {
                    ((x * rx + y * ry) / length_sq).clamp(-1.0, 1.0)
                };
                (x - rx * u).powi(2) + (y - ry * u).powi(2) <= t * t
            }
        }
    }

    /// A selection marquee may have been dragged in either direction.
    pub fn intersects(self, other: Self) -> bool {
        fn overlaps(a: f64, width: f64, b: f64, size: f64) -> bool {
            a.min(a + width) <= b.max(b + size) && b.min(b + size) <= a.max(a + width)
        }
        overlaps(self.x, self.w, other.x, other.w) && overlaps(self.y, self.h, other.y, other.h)
    }

    /// Each handle component is -1, 0, or 1. For example, NE is (1, -1).
    pub fn resize(self, handle: Point, delta: Point, angle: f64, keep_ratio: bool) -> Self {
        let (sx, sy) = handle;
        if handle == (0.0, 0.0) {
            return self;
        }
        let (dx, dy) = rotate(delta, -angle);
        let (mut w, mut h) = (self.w + sx * dx, self.h + sy * dy);
        if keep_ratio && self.w > 0.0 && self.h > 0.0 {
            // Project onto the original diagonal. For an edge drag only its own
            // axis controls scale, so an orthogonal pointer drift has no effect.
            let scale = if sx == 0.0 {
                h / self.h
            } else if sy == 0.0 {
                w / self.w
            } else {
                (w * self.w + h * self.h) / (self.w * self.w + self.h * self.h)
            };
            let scale = scale.max(1.0 / self.w.min(self.h));
            (w, h) = (self.w * scale, self.h * scale);
        } else {
            if sx != 0.0 {
                w = w.max(1.0);
            }
            if sy != 0.0 {
                h = h.max(1.0);
            }
        }
        // The opposite handle stays in the same world position as the center moves.
        let (dw, dh) = ((w - self.w) / 2.0, (h - self.h) / 2.0);
        let (ox, oy) = rotate((sx * dw, sy * dh), angle);
        Self {
            x: self.x + ox - dw,
            y: self.y + oy - dh,
            w,
            h,
        }
    }
}

/// Nearest alignment on one axis. Return (translation, guide position).
pub fn snap(start: f64, size: f64, target: f64, span: f64, tolerance: f64) -> Option<(f64, f64)> {
    let mut best = None;
    let mut limit = tolerance;
    // Prefer centers when two guides require identical movement.
    for guide in [target + span / 2.0, target, target + span] {
        for edge in [start + size / 2.0, start, start + size] {
            let delta = guide - edge;
            if delta.abs() <= limit && (best.is_none() || delta.abs() < limit) {
                limit = delta.abs();
                best = Some((delta, guide));
            }
        }
    }
    best
}

/// Align a child across the secondary axis of a horizontal or vertical stack.
pub fn align(origin: f64, size: f64, child: f64, padding: f64, alignment: i32) -> f64 {
    match alignment {
        1 => origin + (size - child) / 2.0,
        2 => origin + size - padding - child,
        _ => origin + padding,
    }
}

#[cfg(test)]
mod tests;
