use super::*;

const BOX: Rect = Rect {
    x: 10.0,
    y: 20.0,
    w: 100.0,
    h: 40.0,
};

#[test]
fn rotated_shapes_use_their_actual_edges() {
    assert!(BOX.hit(Shape::Rectangle, 90.0, (40.0, 90.0), 0.0));
    assert!(!BOX.hit(Shape::Rectangle, 90.0, (12.0, 50.0), 0.0));
    assert!(!BOX.hit(Shape::Ellipse, 90.0, (40.0, 90.0), 0.0));
    assert!(BOX.hit(Shape::Ellipse, -90.0, (60.0, 93.0), 3.0));
}

#[test]
fn segment_hit_includes_caps_but_not_extension() {
    let line = Shape::Line { flip: true };
    assert!(BOX.hit(line, 0.0, (10.0, 60.0), 0.0));
    assert!(!BOX.hit(line, 0.0, (10.0, 20.0), 2.0));
    assert!(!BOX.hit(line, 0.0, (120.0, 16.0), 5.0));
    let point = Rect {
        w: 0.0,
        h: 0.0,
        ..BOX
    };
    assert!(point.hit(line, 0.0, (13.0, 24.0), 5.0));
}

#[test]
fn marquee_intersection_works_in_reverse() {
    let marquee = Rect {
        x: 140.0,
        y: 100.0,
        w: -50.0,
        h: -60.0,
    };
    assert!(marquee.intersects(BOX));
    assert!(
        !Rect {
            x: 180.0,
            ..marquee
        }
        .intersects(BOX)
    );
}

#[test]
fn rotated_resize_keeps_opposite_corner_fixed() {
    fn corner(b: Rect, (sx, sy): Point, angle: f64) -> Point {
        let offset = rotate((sx * b.w / 2.0, sy * b.h / 2.0), angle);
        (b.x + b.w / 2.0 + offset.0, b.y + b.h / 2.0 + offset.1)
    }
    for handle in [(-1.0, 0.0), (0.0, 1.0), (-1.0, -1.0), (1.0, -1.0)] {
        let next = BOX.resize(handle, (20.0, 15.0), 32.0, true);
        let opposite = (-handle.0, -handle.1);
        let (x, y) = corner(BOX, opposite, 32.0);
        let (nx, ny) = corner(next, opposite, 32.0);
        assert!((x - nx).abs() < 1e-9 && (y - ny).abs() < 1e-9);
        assert!((next.w / next.h - BOX.w / BOX.h).abs() < 1e-9);
    }
    let next = BOX.resize((1.0, 0.0), (0.0, -300.0), 90.0, false);
    assert_eq!(next.w, 1.0);
    assert_eq!(next.h, BOX.h);
}

#[test]
fn snaps_to_nearest_edge_or_center_within_tolerance() {
    assert_eq!(snap(5.0, 10.0, 18.0, 40.0, 3.0), Some((3.0, 18.0)));
    assert_eq!(snap(5.0, 10.0, -10.0, 38.0, 3.0), Some((-1.0, 9.0)));
    assert_eq!(snap(5.0, 10.0, 18.0, 40.0, 2.5), None);
    assert_eq!(snap(5.0, 10.0, 5.0, 10.0, 0.0), Some((0.0, 10.0)));
}

#[test]
fn cross_axis_alignment_respects_padding_and_origin() {
    assert_eq!(align(-20.0, 100.0, 40.0, 5.0, 0), -15.0);
    assert_eq!(align(-20.0, 100.0, 40.0, 5.0, 1), 10.0);
    assert_eq!(align(-20.0, 100.0, 40.0, 5.0, 2), 35.0);
}
