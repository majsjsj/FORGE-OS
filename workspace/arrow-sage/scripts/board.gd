class_name Board
extends Control
## Renders the arrow field and turns gestures (tap, long-press, pan, pinch) into game events.

signal escaped(streak: int, remaining: int)
signal blocked
signal cleared

const LONG_PRESS := 0.35

var cols := 0
var rows := 0
var arrows: Array = []
var occ := PackedInt32Array()
var mask := PackedByteArray()
var remaining := 0
var streak := 0
var ink := Color.BLACK
var dots_color := Color(0, 0, 0, 0.16)
var show_dots := true
var interactive := true
var hint_id := -1
var hint_time := 0.0

var _cell := 20.0
var _zoom := 1.0
var _offset := Vector2.ZERO
var _press := {}
var _token := 0
var _holding := false
var _preview_id := -1
var _preview_alpha := 0.0
var _gesture_until := 0

func load_level(data: Dictionary) -> void:
	cols = data.c
	rows = data.r
	mask = data.mask
	occ = data.occ
	arrows = []
	for a in data.arrows:
		arrows.append({"p": a.p, "d": a.d, "id": a.id, "out": false, "done": false, "s": 0.0, "v": 0.0, "shake": 0.0, "flash": 0.0})
	remaining = arrows.size()
	streak = 0
	hint_id = -1
	_preview_id = -1
	interactive = true
	_fit()

func _notification(what: int) -> void:
	if what == NOTIFICATION_RESIZED:
		_fit()

func _fit() -> void:
	if cols == 0 or size.x < 10.0:
		return
	_cell = maxf(floorf(minf((size.x - 12.0) / cols, (size.y - 12.0) / rows)), 10.0)
	_zoom = 1.0
	_offset = (size - Vector2(cols, rows) * _cell) / 2.0
	for a in arrows:
		_prep(a)
	queue_redraw()

## Cache world-space geometry: the snake body plus a long straight extension past the head.
func _prep(a: Dictionary) -> void:
	var pts := PackedVector2Array()
	for idx in a.p:
		pts.append(Vector2(idx % cols + 0.5, idx / cols + 0.5) * _cell)
	var dv := Vector2(LevelGen.DIRS[a.d])
	if pts.size() == 1:
		pts.insert(0, pts[0] - dv * _cell * 0.34)
	var cum := PackedFloat32Array([0.0])
	var total := 0.0
	for i in range(1, pts.size()):
		total += pts[i].distance_to(pts[i - 1])
		cum.append(total)
	var head: Vector2 = pts[pts.size() - 1]
	var hc: int = a.p[a.p.size() - 1]
	var hx := hc % cols
	var hy := hc / cols
	var edge := 0.0
	match int(a.d):
		0: edge = hy + 0.5
		1: edge = cols - hx - 0.5
		2: edge = rows - hy - 0.5
		3: edge = hx + 0.5
	var ext := (cols + rows + 6) * _cell
	pts.append(head + dv * ext)
	cum.append(total + ext)
	a["pts"] = pts
	a["cum"] = cum
	a["body"] = total
	a["edge"] = edge * _cell

func _at(a: Dictionary, s: float) -> Vector2:
	var q: PackedVector2Array = a.pts
	var cm: PackedFloat32Array = a.cum
	var i := 1
	while i < q.size() - 1 and cm[i] < s:
		i += 1
	var t := (s - cm[i - 1]) / maxf(cm[i] - cm[i - 1], 0.0001)
	return q[i - 1].lerp(q[i], t)

func _blocker(a: Dictionary) -> int:
	var hc: int = a.p[a.p.size() - 1]
	var x := hc % cols
	var y := hc / cols
	var dv: Vector2i = LevelGen.DIRS[a.d]
	while true:
		x += dv.x
		y += dv.y
		if x < 0 or y < 0 or x >= cols or y >= rows:
			return -1
		var o := occ[y * cols + x]
		if o >= 0 and o != a.id:
			return o
	return -1

func tap(i: int) -> void:
	var a: Dictionary = arrows[i]
	if a.out or not interactive:
		return
	var b := _blocker(a)
	if b < 0:
		a.out = true
		for cell in a.p:
			occ[cell] = -1
		remaining -= 1
		streak += 1
		escaped.emit(streak, remaining)
		if remaining == 0:
			cleared.emit()
	else:
		a.shake = 0.35
		arrows[b].flash = 0.7
		streak = 0
		blocked.emit()
	queue_redraw()

## Highlights the free arrow whose removal frees the most other arrows.
func request_hint() -> bool:
	var best := -1
	var best_score := -1
	for a in arrows:
		if a.out or _blocker(a) >= 0:
			continue
		_set_occ(a, -1)
		var score := 0
		for b in arrows:
			if not b.out and b.id != a.id and _blocker(b) < 0:
				score += 1
		_set_occ(a, a.id)
		if score > best_score:
			best_score = score
			best = a.id
	if best < 0:
		return false
	hint_id = best
	hint_time = 4.0
	queue_redraw()
	return true

func _set_occ(a: Dictionary, v: int) -> void:
	for cell in a.p:
		occ[cell] = v

func zoom_at(pos: Vector2, factor: float) -> void:
	var nz := clampf(_zoom * factor, 0.5, 3.5)
	_offset = pos - (pos - _offset) * nz / _zoom
	_zoom = nz
	_clamp()
	queue_redraw()

func zoom_centre(factor: float) -> void:
	zoom_at(size / 2.0, factor)

func _clamp() -> void:
	var bw := cols * _cell * _zoom
	var bh := rows * _cell * _zoom
	_offset.x = clampf(_offset.x, _cell - bw, size.x - _cell)
	_offset.y = clampf(_offset.y, _cell - bh, size.y - _cell)

func _hit(pos: Vector2) -> int:
	var w := (pos - _offset) / _zoom / _cell
	var cx := floori(w.x)
	var cy := floori(w.y)
	if cx < 0 or cy < 0 or cx >= cols or cy >= rows:
		return -1
	return occ[cy * cols + cx]

func _gui_input(event: InputEvent) -> void:
	if cols == 0:
		return
	if event is InputEventMouseButton:
		var mb := event as InputEventMouseButton
		if mb.button_index == MOUSE_BUTTON_LEFT:
			if mb.pressed:
				_on_down(mb.position)
			else:
				_on_up()
		elif mb.pressed and mb.button_index == MOUSE_BUTTON_WHEEL_UP:
			zoom_at(mb.position, 1.15)
		elif mb.pressed and mb.button_index == MOUSE_BUTTON_WHEEL_DOWN:
			zoom_at(mb.position, 1.0 / 1.15)
	elif event is InputEventMouseMotion and not _press.is_empty():
		var mm := event as InputEventMouseMotion
		_on_move(mm.position, mm.relative)
	elif event is InputEventMagnifyGesture:
		var mg := event as InputEventMagnifyGesture
		_gesture_until = Time.get_ticks_msec() + 250
		_cancel_press()
		zoom_at(mg.position, mg.factor)

func _on_down(pos: Vector2) -> void:
	_token += 1
	_press = {"pos": pos, "id": _hit(pos), "moved": false, "long": false}
	var token := _token
	if _press.id >= 0 and interactive:
		get_tree().create_timer(LONG_PRESS).timeout.connect(func(): _long_press(token))

func _long_press(token: int) -> void:
	if token != _token or _press.is_empty() or _press.moved:
		return
	if arrows[_press.id].out:
		return
	_press.long = true
	_preview_id = _press.id
	_preview_alpha = 1.0
	_holding = true
	Input.vibrate_handheld(15)
	queue_redraw()

func _on_move(pos: Vector2, rel: Vector2) -> void:
	if Time.get_ticks_msec() < _gesture_until:
		return
	if not _press.moved and pos.distance_to(_press.pos) > 10.0:
		_press.moved = true
		_holding = false
	if _press.moved:
		_offset += rel
		_clamp()
		queue_redraw()

func _on_up() -> void:
	if _press.is_empty():
		return
	var p := _press
	_press = {}
	_token += 1
	_holding = false
	if not p.long and not p.moved and p.id >= 0 and Time.get_ticks_msec() >= _gesture_until:
		tap(p.id)

func _cancel_press() -> void:
	_press = {}
	_token += 1
	_holding = false

func _process(delta: float) -> void:
	var busy := false
	for a in arrows:
		if a.done:
			continue
		if a.out:
			a.v = (a.v if a.v > 0.0 else _cell * 3.0) + _cell * 90.0 * delta
			a.s += a.v * delta
			busy = true
			if a.s > a.edge + a.body + _cell * 0.3:
				a.done = true
		if a.shake > 0.0:
			a.shake = maxf(a.shake - delta, 0.0)
			busy = true
		if a.flash > 0.0:
			a.flash = maxf(a.flash - delta, 0.0)
			busy = true
	if hint_id >= 0:
		hint_time -= delta
		busy = true
		if hint_time <= 0.0:
			hint_id = -1
	if _preview_id >= 0:
		busy = true
		if not _holding:
			_preview_alpha -= delta / 0.6
			if _preview_alpha <= 0.0:
				_preview_id = -1
	if busy:
		queue_redraw()

func _draw() -> void:
	draw_set_transform(_offset, 0.0, Vector2(_zoom, _zoom))
	var w := maxf(_cell * 0.14, 1.2 / _zoom)
	if show_dots and cols * rows <= 450:
		for i in cols * rows:
			if mask[i] == 1:
				draw_circle(Vector2(i % cols + 0.5, i / cols + 0.5) * _cell, _cell * 0.05, dots_color)
	for a in arrows:
		if not a.done:
			_draw_arrow(a, w)
	if _preview_id >= 0:
		_draw_preview(w)

func _draw_arrow(a: Dictionary, w: float) -> void:
	var col := ink
	if a.flash > 0.0:
		col = Color("ff4d5e")
	elif a.id == hint_id and not a.out:
		col = Color("2f8cff")
	var dv := Vector2(LevelGen.DIRS[a.d])
	var s: float = a.s if a.out else 0.0
	var e: float = s + a.body
	var pts := PackedVector2Array([_at(a, s)])
	for i in a.pts.size():
		if a.cum[i] > s and a.cum[i] < e:
			pts.append(a.pts[i])
	pts.append(_at(a, e))
	if a.shake > 0.0 and not a.out:
		var dx := sin(a.shake * 60.0) * _cell * 0.1
		for i in pts.size():
			pts[i] = pts[i] + Vector2(dx, 0.0)
	draw_polyline(pts, col, w, true)
	var h := pts[pts.size() - 1]
	var n := Vector2(-dv.y, dv.x)
	draw_colored_polygon(PackedVector2Array([h + dv * _cell * 0.46, h + n * _cell * 0.22, h - n * _cell * 0.22]), col)

func _draw_preview(w: float) -> void:
	var a: Dictionary = arrows[_preview_id]
	if a.out:
		return
	var dv := Vector2(LevelGen.DIRS[a.d])
	var hc: int = a.p[a.p.size() - 1]
	var head := Vector2(hc % cols + 0.5, hc / cols + 0.5) * _cell
	var dist: float = a.edge + _cell * 0.2
	var col := ink
	var blk := _blocker(a)
	if blk >= 0:
		var steps := 0
		var x := hc % cols
		var y := hc / cols
		while true:
			x += LevelGen.DIRS[a.d].x
			y += LevelGen.DIRS[a.d].y
			var o := occ[y * cols + x]
			if o >= 0 and o != a.id:
				break
			steps += 1
		dist = (steps + 0.5) * _cell
		col = Color("ff4d5e")
	col.a = clampf(_preview_alpha, 0.0, 1.0) * 0.85
	var p1 := head + dv * dist
	draw_dashed_line(head + dv * _cell * 0.6, p1, col, w * 0.7, _cell * 0.22, true)
	draw_circle(p1, _cell * 0.12, col)
