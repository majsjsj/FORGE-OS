class_name Burst
extends Control
## Sunburst backdrop for the level-complete screen.

var base := Color("139dff")
var ray := Color("2ab4ff")

func _draw() -> void:
	draw_rect(Rect2(Vector2.ZERO, size), base)
	var centre := Vector2(size.x * 0.5, size.y * 0.7)
	var reach := size.length()
	var rays := 24
	for i in range(0, rays, 2):
		var a0 := TAU * i / rays
		var a1 := TAU * (i + 1) / rays
		draw_colored_polygon(PackedVector2Array([centre, centre + Vector2(cos(a0), sin(a0)) * reach, centre + Vector2(cos(a1), sin(a1)) * reach]), ray)
