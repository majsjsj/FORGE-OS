class_name Shapes
extends RefCounted
## Procedural silhouettes in normalised board space: u, v in [-1, 1], v grows downwards.

const COUNT := 20

static func _poly(u: float, v: float, p: Array) -> bool:
	var inside := false
	var j := p.size() - 2
	for i in range(0, p.size(), 2):
		var ax: float = p[i]
		var ay: float = p[i + 1]
		var bx: float = p[j]
		var by: float = p[j + 1]
		if (ay > v) != (by > v) and u < (bx - ax) * (v - ay) / (by - ay) + ax:
			inside = not inside
		j = i
	return inside

static func _circle(u: float, v: float, x: float, y: float, r: float) -> bool:
	return (u - x) * (u - x) + (v - y) * (v - y) <= r * r

static func contains(shape: int, u: float, v: float) -> bool:
	var q := Vector2(u, v).length()
	match shape:
		1:
			return q <= 1.0
		2:
			var hx := u * 1.25
			var hy := -v * 1.25 + 0.2
			return pow(hx * hx + hy * hy - 1.0, 3.0) - hx * hx * hy * hy * hy <= 0.0
		3:
			return absf(u) + absf(v) <= 1.0
		4:
			var s := PI * 0.4
			var m := fposmod(atan2(v, u) + PI / 2.0 + s / 2.0, s) - s / 2.0
			return q <= 0.45 + 0.55 * (1.0 - absf(m) / (s / 2.0))
		5:
			return absf(u) <= 0.36 or absf(v) <= 0.36
		6:
			return absf(u) <= (v + 1.0) / 2.0
		7:
			return q >= 0.5 and q <= 1.0
		8:
			return _poly(u, v, [0.3, -1.0, -0.5, 0.1, -0.05, 0.1, -0.3, 1.0, 0.5, -0.2, 0.05, -0.2])
		9:
			return q <= 1.0 and (u - 0.5) * (u - 0.5) + (v + 0.1) * (v + 0.1) >= 0.65
		10:
			return _circle(u, v, -0.5, 0.25, 0.45) or _circle(u, v, 0.0, -0.05, 0.6) or _circle(u, v, 0.55, 0.25, 0.4) or (absf(u) <= 0.8 and v >= 0.25 and v <= 0.7)
		11:
			return q <= 0.4 + 0.6 * absf(cos(2.5 * atan2(v, u)))
		12:
			var fx := (u + 0.2) / 0.8
			return fx * fx + (v / 0.5) * (v / 0.5) <= 1.0 or _poly(u, v, [0.5, 0.0, 1.0, -0.5, 1.0, 0.5])
		13:
			return _poly(u, v, [-0.3, -0.6, 0.3, -0.6, 0.3, 0.75, -0.3, 0.75]) or _poly(u, v, [-0.3, -0.6, 0.0, -1.0, 0.3, -0.6]) or _poly(u, v, [-0.3, 0.2, -0.75, 0.85, -0.3, 0.75]) or _poly(u, v, [0.3, 0.2, 0.75, 0.85, 0.3, 0.75])
		14:
			return _circle(u, v, 0.0, 0.2, 0.78) or _poly(u, v, [-0.78, -0.15, -0.62, -0.95, -0.1, -0.55]) or _poly(u, v, [0.78, -0.15, 0.62, -0.95, 0.1, -0.55])
		15:
			return _poly(u, v, [-0.65, -0.9, 0.65, -0.9, 0.5, 0.05, 0.18, 0.3, 0.18, 0.55, 0.55, 0.65, 0.55, 0.95, -0.55, 0.95, -0.55, 0.65, -0.18, 0.55, -0.18, 0.3, -0.5, 0.05])
		16:
			return (v <= 0.1 and u * u + ((v - 0.1) / 1.1) * ((v - 0.1) / 1.1) <= 1.0) or (absf(u) <= 0.3 and v > 0.1 and v <= 1.0)
		17:
			return _poly(u, v, [-1.0, -0.05, 0.0, -1.0, 1.0, -0.05]) or _poly(u, v, [-0.75, -0.05, 0.75, -0.05, 0.75, 1.0, -0.75, 1.0])
		18:
			return q <= 1.0 and not _circle(u, v, -0.38, -0.25, 0.15) and not _circle(u, v, 0.38, -0.25, 0.15) and not (v > 0.2 and q >= 0.5 and q <= 0.72)
		19:
			return _poly(u, v, [0.0, -1.0, -0.7, -0.1, 0.7, -0.1]) or _poly(u, v, [0.0, -0.5, -0.9, 0.5, 0.9, 0.5]) or _poly(u, v, [-0.15, 0.5, 0.15, 0.5, 0.15, 1.0, -0.15, 1.0])
	return true
