class_name Rating
extends Control
## Row of hearts or stars; `filled` of `total` are drawn in the active colour.

enum Kind { HEART, STAR }

var kind := Kind.HEART
var total := 3
var filled := 3
var active := Color("ff4d5e")
var idle := Color(0, 0, 0, 0.15)
var icon_size := 28.0

func setup(k: Kind, count: int, full: int, px: float, on: Color, off: Color) -> void:
	kind = k
	total = count
	filled = full
	icon_size = px
	active = on
	idle = off
	custom_minimum_size = Vector2((px + 8.0) * count, px)
	queue_redraw()

func _draw() -> void:
	for i in total:
		var c := Vector2((icon_size + 8.0) * i + icon_size / 2.0, icon_size / 2.0)
		draw_colored_polygon(_shape(c), active if i < filled else idle)

func _shape(c: Vector2) -> PackedVector2Array:
	var pts := PackedVector2Array()
	if kind == Kind.HEART:
		for i in 28:
			var t := TAU * i / 28.0
			var x := 16.0 * pow(sin(t), 3.0)
			var y := -(13.0 * cos(t) - 5.0 * cos(2.0 * t) - 2.0 * cos(3.0 * t) - cos(4.0 * t))
			pts.append(c + Vector2(x, y) * icon_size / 34.0)
	else:
		for i in 10:
			var r := icon_size / 2.0 * (1.0 if i % 2 == 0 else 0.45)
			var a := -PI / 2.0 + TAU * i / 10.0
			pts.append(c + Vector2(cos(a), sin(a)) * r)
	return pts
