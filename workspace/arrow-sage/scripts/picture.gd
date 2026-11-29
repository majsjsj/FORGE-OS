class_name Picture
extends Control
## Thin-line view of the finished silhouette, shown on the win card.

var cols := 1
var rows := 1
var arrows: Array = []

func show_level(c: int, r: int, list: Array, cell: float) -> void:
	cols = c
	rows = r
	arrows = list
	custom_minimum_size = Vector2(c, r) * cell
	queue_redraw()

func _draw() -> void:
	var k := size.x / cols
	var col := Color("10205c")
	for a in arrows:
		var pts := PackedVector2Array()
		for idx in a.p:
			pts.append(Vector2(idx % cols + 0.5, idx / cols + 0.5) * k)
		var dv := Vector2(LevelGen.DIRS[a.d])
		var head: Vector2 = pts[pts.size() - 1]
		if pts.size() == 1:
			pts.insert(0, head - dv * k * 0.34)
		draw_polyline(pts, col, maxf(k * 0.14, 1.0), true)
		var n := Vector2(-dv.y, dv.x)
		draw_colored_polygon(PackedVector2Array([head + dv * k * 0.42, head + n * k * 0.24, head - n * k * 0.24]), col)
