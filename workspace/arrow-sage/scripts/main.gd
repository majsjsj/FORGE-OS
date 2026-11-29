extends Control
## App shell: screens, HUD, dialogs, persistence and audio.
## Gameplay is delegated to Board (input and rendering) and LevelGen (pure level logic).

const BG: Array[Color] = [Color("ffffff"), Color("f7f0dd"), Color("eceff3"), Color("e4f4ea"), Color("e3effb"), Color("fbe8ee"), Color("141414")]
const LINE: Array[Color] = [Color("111111"), Color("0d2a6b"), Color("6b3a1e"), Color("1c6b3a"), Color("8a1f3d")]
const ACCENT := Color("2f6bff")
const SAVE_PATH := "user://arrow_sage.cfg"
const FLAGS: Array[String] = ["EG", "SA", "AE", "MA", "US", "GB", "BR", "TR"]
const T := {
	"play": ["Level", "المستوى"], "daily": ["Daily puzzle", "لغز اليوم"], "how": ["How to play", "طريقة اللعب"],
	"set": ["Settings", "الإعدادات"], "back": ["Back", "رجوع"], "win": ["Level complete!", "خلّصت المستوى!"],
	"lose": ["Out of hearts", "خلصت القلوب"], "next": ["Next", "التالي"], "retry": ["Try again", "حاول تاني"],
	"home": ["Home", "الرئيسية"], "easy": ["Easy", "سهل"], "normal": ["Normal", "عادي"], "hard": ["Hard", "صعب"],
	"sound": ["Sound", "الصوت"], "vib": ["Vibration", "الاهتزاز"], "dots": ["Grid dots", "نقط الشبكة"],
	"lang": ["Language", "اللغة"], "colors": ["Colors", "الألوان"], "reset": ["Reset progress", "مسح التقدم"],
	"sure": ["Tap again to erase", "اضغط تاني للمسح"], "on": ["On", "شغال"], "off": ["Off", "مقفول"],
	"hint": ["Hint", "تلميح"], "grid": ["Dots", "نقط"], "left": ["left", "متبقي"], "got": ["Got it", "تمام"],
	"tag": ["Tap arrows to slide them out. Think before you tap.", "اضغط على الأسهم عشان تخرجها. فكّر قبل ما تضغط."],
	"dsub": ["Same puzzle for everyone today", "نفس اللغز للكل النهارده"], "done": ["Done today", "خلصته النهارده"],
	"nohint": ["No hints left", "مفيش تلميحات"], "bg": ["Background", "الخلفية"], "arrow": ["Arrows", "الأسهم"],
	"h1": ["Tap an arrow to slide it out of the board.", "اضغط على سهم عشان يطلع برّه اللوحة."],
	"h2": ["If another arrow is in its way you lose a heart. You have 3.", "لو سهم تاني في طريقه تخسر قلب. معاك 3."],
	"h3": ["Long-press an arrow to preview its path. Pinch to zoom.", "اضغط مطوّلاً على سهم عشان تشوف طريقه. كبّر بإصبعين."],
}

var cfg := {"level": 1, "hints": 5, "stars": 0, "skill": 0.0, "sound": true, "vibrate": true, "lang": "", "dots": true, "bg": 0, "ink": 0, "daily_done": "", "streak": 0, "last_day": ""}
var hearts := 3
var mistakes := 0
var level := 1
var is_daily := false
var ink := Color("111111")
var back: ColorRect
var board: Board
var screens := {}
var loc: Array = []
var muted: Array = []
var hud_title: Label
var hud_diff: Label
var hud_left: Label
var hearts_ctl: Rating
var hint_btn: Button
var play_btn: Button
var daily_btn: Button
var stats_lbl: Label
var settings_btns := {}
var colour_box: VBoxContainer
var m_how: Control
var m_lose: Control
var m_colour: Control
var picture: Picture
var win_stars: Rating
var confetti: CPUParticles2D
var toast_lbl: Label
var reset_armed := false
var players: Array[AudioStreamPlayer] = []
var next_player := 0

func _ready() -> void:
	_load()
	_build()
	_apply_palette()
	_relocalize()
	_show("home")

func _load() -> void:
	var f := ConfigFile.new()
	if f.load(SAVE_PATH) == OK:
		for k in cfg.keys():
			cfg[k] = f.get_value("s", k, cfg[k])
	if cfg.lang == "":
		cfg.lang = "ar" if OS.get_locale_language() == "ar" and not OS.has_feature("web") else "en"

func _save() -> void:
	var f := ConfigFile.new()
	for k in cfg.keys():
		f.set_value("s", k, cfg[k])
	f.save(SAVE_PATH)

func tx(key: String) -> String:
	return T[key][1 if cfg.lang == "ar" else 0]

# ---------- construction ----------

func _build() -> void:
	set_anchors_preset(Control.PRESET_FULL_RECT)
	back = ColorRect.new()
	back.set_anchors_preset(Control.PRESET_FULL_RECT)
	add_child(back)
	for i in 3:
		var p := AudioStreamPlayer.new()
		add_child(p)
		players.append(p)
	screens.home = _screen()
	screens.game = _screen()
	screens.settings = _screen()
	_build_home(screens.home)
	_build_game(screens.game)
	_build_settings(screens.settings)
	_build_win()
	_build_modals()
	toast_lbl = Label.new()
	toast_lbl.set_anchors_preset(Control.PRESET_CENTER_BOTTOM)
	toast_lbl.position.y -= 90.0
	toast_lbl.modulate.a = 0.0
	toast_lbl.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(toast_lbl)

func _screen() -> MarginContainer:
	var m := MarginContainer.new()
	m.set_anchors_preset(Control.PRESET_FULL_RECT)
	m.add_theme_constant_override("margin_left", 20)
	m.add_theme_constant_override("margin_right", 20)
	m.add_theme_constant_override("margin_top", 34)
	m.add_theme_constant_override("margin_bottom", 24)
	m.hide()
	add_child(m)
	return m

func _label(parent: Node, key: String, px: int, is_muted := false) -> Label:
	var l := Label.new()
	l.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	l.add_theme_font_size_override("font_size", px)
	if key != "":
		loc.append([l, key])
	if is_muted:
		muted.append(l)
	parent.add_child(l)
	return l

func _button(parent: Node, key: String, cb: Callable, primary := false) -> Button:
	var b := Button.new()
	b.custom_minimum_size = Vector2(0, 56)
	b.pressed.connect(cb)
	b.pressed.connect(func(): _sfx(520.0, 0.05))
	if key != "":
		loc.append([b, key])
	if primary:
		for st in ["normal", "hover", "pressed", "focus"]:
			b.add_theme_stylebox_override(st, _box(ACCENT if st != "pressed" else ACCENT.darkened(0.2), 16))
		for c in ["font_color", "font_hover_color", "font_pressed_color", "font_focus_color"]:
			b.add_theme_color_override(c, Color.WHITE)
	parent.add_child(b)
	return b

func _box(c: Color, radius: int) -> StyleBoxFlat:
	var s := StyleBoxFlat.new()
	s.bg_color = c
	s.set_corner_radius_all(radius)
	s.content_margin_left = 18
	s.content_margin_right = 18
	s.content_margin_top = 10
	s.content_margin_bottom = 10
	return s

func _vbox(parent: Node, sep := 14) -> VBoxContainer:
	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", sep)
	parent.add_child(v)
	return v

func _build_home(m: Control) -> void:
	var v := _vbox(m)
	v.alignment = BoxContainer.ALIGNMENT_CENTER
	var logo := Control.new()
	logo.custom_minimum_size = Vector2(130, 120)
	logo.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	logo.draw.connect(_draw_logo.bind(logo))
	v.add_child(logo)
	var title := _label(v, "", 46)
	title.text = "Arrow Sage"
	_label(v, "tag", 18, true)
	play_btn = _button(v, "", func(): start_level(false), true)
	play_btn.custom_minimum_size = Vector2(0, 64)
	daily_btn = _button(v, "", func(): start_level(true))
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 12)
	v.add_child(row)
	for spec in [["how", func(): m_how.show()], ["set", func(): _show("settings")]]:
		var b := _button(row, spec[0], spec[1])
		b.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	stats_lbl = _label(v, "", 16, true)

func _draw_logo(c: Control) -> void:
	c.draw_polyline(PackedVector2Array([Vector2(14, 34), Vector2(92, 34), Vector2(92, 66), Vector2(36, 66), Vector2(36, 96), Vector2(104, 96)]), ink, 9.0, true)
	c.draw_colored_polygon(PackedVector2Array([Vector2(102, 80), Vector2(124, 96), Vector2(102, 112)]), ink)
	c.draw_colored_polygon(PackedVector2Array([Vector2(8, 34), Vector2(30, 14), Vector2(30, 54)]), ACCENT)

func _build_game(m: Control) -> void:
	var v := _vbox(m, 8)
	var top := HBoxContainer.new()
	top.add_theme_constant_override("separation", 10)
	v.add_child(top)
	var gear := _button(top, "set", func(): _show("settings"))
	gear.custom_minimum_size = Vector2(110, 52)
	gear.add_theme_font_size_override("font_size", 16)
	var mid := _vbox(top, 0)
	mid.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	hud_title = _label(mid, "", 26)
	hud_diff = _label(mid, "", 15, true)
	hud_left = _label(top, "", 16, true)
	hud_left.custom_minimum_size = Vector2(110, 0)
	hearts_ctl = Rating.new()
	hearts_ctl.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	v.add_child(hearts_ctl)
	board = Board.new()
	board.size_flags_vertical = Control.SIZE_EXPAND_FILL
	board.clip_contents = true
	board.escaped.connect(_on_escaped)
	board.blocked.connect(_on_blocked)
	board.cleared.connect(func(): get_tree().create_timer(0.7).timeout.connect(_win))
	v.add_child(board)
	var bar := HBoxContainer.new()
	bar.add_theme_constant_override("separation", 8)
	v.add_child(bar)
	for spec in [["", "-", func(): board.zoom_centre(1.0 / 1.3)], ["", "+", func(): board.zoom_centre(1.3)], ["grid", "", _toggle_dots], ["colors", "", func(): m_colour.show()], ["hint", "", _use_hint], ["home", "", func(): _show("home")]]:
		var b := _button(bar, spec[0], spec[2])
		b.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		b.add_theme_font_size_override("font_size", 16)
		if spec[1] != "":
			b.text = spec[1]
			b.add_theme_font_size_override("font_size", 26)
		if spec[0] == "hint":
			hint_btn = b

func _build_settings(m: Control) -> void:
	var v := _vbox(m)
	_button(v, "back", func(): _show("game" if board.cols > 0 and not board.arrows.is_empty() and screens.game.get_meta("from", false) else "home"))
	_label(v, "set", 30)
	for k in ["sound", "vib", "dots", "lang"]:
		settings_btns[k] = _button(v, "", _on_setting.bind(k))
	_button(v, "colors", func(): m_colour.show())
	settings_btns.reset = _button(v, "reset", _on_reset)

func _build_win() -> void:
	var w := Control.new()
	w.set_anchors_preset(Control.PRESET_FULL_RECT)
	w.hide()
	add_child(w)
	screens.win = w
	var bg := Burst.new()
	bg.set_anchors_preset(Control.PRESET_FULL_RECT)
	w.add_child(bg)
	confetti = CPUParticles2D.new()
	confetti.amount = 70
	confetti.lifetime = 3.2
	confetti.one_shot = true
	confetti.emitting = false
	confetti.explosiveness = 0.15
	confetti.emission_shape = CPUParticles2D.EMISSION_SHAPE_RECTANGLE
	confetti.direction = Vector2.DOWN
	confetti.spread = 25.0
	confetti.gravity = Vector2(0, 260)
	confetti.initial_velocity_min = 80.0
	confetti.initial_velocity_max = 220.0
	confetti.angular_velocity_min = -300.0
	confetti.angular_velocity_max = 300.0
	confetti.scale_amount_min = 4.0
	confetti.scale_amount_max = 8.0
	confetti.color = Color("ff5d73")
	confetti.hue_variation_min = -1.0
	confetti.hue_variation_max = 1.0
	w.add_child(confetti)
	var c := CenterContainer.new()
	c.set_anchors_preset(Control.PRESET_FULL_RECT)
	w.add_child(c)
	var v := _vbox(c, 16)
	v.alignment = BoxContainer.ALIGNMENT_CENTER
	var t := _label(v, "win", 36)
	t.add_theme_color_override("font_color", Color.WHITE)
	var card := PanelContainer.new()
	card.add_theme_stylebox_override("panel", _box(Color.WHITE, 24))
	card.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	v.add_child(card)
	picture = Picture.new()
	card.add_child(picture)
	win_stars = Rating.new()
	win_stars.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	v.add_child(win_stars)
	var nb := _button(v, "next", _on_next)
	nb.custom_minimum_size = Vector2(360, 66)
	for st in ["normal", "hover", "pressed", "focus"]:
		nb.add_theme_stylebox_override(st, _box(Color.WHITE, 33))
	for c2 in ["font_color", "font_hover_color", "font_pressed_color", "font_focus_color"]:
		nb.add_theme_color_override(c2, Color("1a8cff"))
	var hb := _button(v, "home", func(): _show("home"))
	for st in ["normal", "hover", "pressed", "focus"]:
		hb.add_theme_stylebox_override(st, StyleBoxEmpty.new())
	for c3 in ["font_color", "font_hover_color", "font_pressed_color", "font_focus_color"]:
		hb.add_theme_color_override(c3, Color.WHITE)

func _modal(title_key: String) -> Array:
	var dim := ColorRect.new()
	dim.color = Color(0.03, 0.04, 0.12, 0.6)
	dim.set_anchors_preset(Control.PRESET_FULL_RECT)
	dim.hide()
	add_child(dim)
	var c := CenterContainer.new()
	c.set_anchors_preset(Control.PRESET_FULL_RECT)
	dim.add_child(c)
	var p := PanelContainer.new()
	p.custom_minimum_size = Vector2(430, 0)
	c.add_child(p)
	var mc := MarginContainer.new()
	for side in ["left", "right", "top", "bottom"]:
		mc.add_theme_constant_override("margin_" + side, 22)
	p.add_child(mc)
	var v := _vbox(mc, 12)
	_label(v, title_key, 28)
	return [dim, v]

func _build_modals() -> void:
	var a := _modal("how")
	m_how = a[0]
	for k in ["h1", "h2", "h3"]:
		_label(a[1], k, 18, true)
	_button(a[1], "got", func(): m_how.hide(), true)
	var b := _modal("lose")
	m_lose = b[0]
	_button(b[1], "retry", func(): start_level(is_daily), true)
	_button(b[1], "home", func(): _show("home"))
	var c := _modal("colors")
	m_colour = c[0]
	colour_box = c[1]
	_button(c[1], "got", func(): m_colour.hide(), true)
	_refresh_colours()

func _refresh_colours() -> void:
	for ch in colour_box.get_children():
		if ch.has_meta("swatches"):
			ch.queue_free()
	for spec in [["bg", BG, "bg", 0], ["arrow", LINE, "ink", 1]]:
		var row := HFlowContainer.new()
		row.set_meta("swatches", true)
		row.alignment = FlowContainer.ALIGNMENT_CENTER
		row.add_theme_constant_override("h_separation", 10)
		var cols: Array = spec[1]
		for i in cols.size() + int(spec[3]):
			var b := Button.new()
			b.custom_minimum_size = Vector2(46, 46)
			var col: Color = cols[i - int(spec[3])] if i >= int(spec[3]) else Color("888888")
			var sel: bool = int(cfg[spec[2]]) == i
			for st in ["normal", "hover", "pressed", "focus"]:
				var sb := _box(col, 23)
				sb.set_border_width_all(4 if sel else 1)
				sb.border_color = ACCENT if sel else Color(0, 0, 0, 0.25)
				b.add_theme_stylebox_override(st, sb)
			b.pressed.connect(_pick_colour.bind(spec[2], i))
			row.add_child(b)
		colour_box.add_child(row)
		colour_box.move_child(row, 1 + int(spec[3]))

func _pick_colour(key: String, i: int) -> void:
	cfg[key] = i
	_save()
	_apply_palette()
	_refresh_colours()

# ---------- theme, text, navigation ----------

func _apply_palette() -> void:
	var bg: Color = BG[int(cfg.bg)]
	var dark := bg.get_luminance() < 0.3
	var fg := Color("f2f2f2") if dark else Color("111111")
	var line: Color = LINE[int(cfg.ink) - 1] if int(cfg.ink) > 0 else fg
	ink = fg
	back.color = bg
	var mut := fg.lerp(bg, 0.5)
	var card := fg.lerp(bg, 0.92)
	var t := Theme.new()
	t.default_font_size = 20
	t.set_color("font_color", "Label", fg)
	for c in ["font_color", "font_hover_color", "font_pressed_color", "font_focus_color"]:
		t.set_color(c, "Button", fg)
	t.set_stylebox("normal", "Button", _box(card, 16))
	t.set_stylebox("hover", "Button", _box(fg.lerp(bg, 0.88), 16))
	t.set_stylebox("pressed", "Button", _box(fg.lerp(bg, 0.8), 16))
	t.set_stylebox("disabled", "Button", _box(card, 16))
	var focus := _box(Color(0, 0, 0, 0), 16)
	focus.set_border_width_all(3)
	focus.border_color = ACCENT
	t.set_stylebox("focus", "Button", focus)
	t.set_stylebox("panel", "PanelContainer", _box(bg.lerp(fg, 0.03) if not dark else bg.lerp(fg, 0.1), 24))
	theme = t
	for l in muted:
		l.add_theme_color_override("font_color", mut)
	board.ink = line
	board.dots_color = fg.lerp(bg, 0.82)
	board.show_dots = cfg.dots
	board.queue_redraw()
	for s in screens.values():
		s.queue_redraw()

func _relocalize() -> void:
	var rtl: bool = cfg.lang == "ar"
	layout_direction = Control.LAYOUT_DIRECTION_RTL if rtl else Control.LAYOUT_DIRECTION_LTR
	for pair in loc:
		pair[0].text = tx(pair[1])
	_refresh_home()
	for k in ["sound", "vib", "dots"]:
		var on: bool = cfg.sound if k == "sound" else (cfg.vibrate if k == "vib" else cfg.dots)
		settings_btns[k].text = tx(k) + ": " + tx("on" if on else "off")
	settings_btns.lang.text = tx("lang") + ": " + ("العربية" if cfg.lang == "ar" else "English")
	if board.cols > 0:
		_refresh_hud()

func _refresh_home() -> void:
	play_btn.text = tx("play") + " " + str(int(cfg.level))
	var day := _today()
	daily_btn.text = tx("daily") + "\n" + (tx("done") if cfg.daily_done == day else tx("dsub") + "  ·  " + str(_streak()))
	stats_lbl.text = "%d ★   ·   %d %s" % [int(cfg.stars), int(cfg.hints), tx("hint")]

func _show(name: String) -> void:
	for k in screens:
		screens[k].visible = k == name
	for m in [m_how, m_lose, m_colour]:
		m.hide()
	screens.game.set_meta("from", name == "game" or (name == "settings" and screens.game.get_meta("from", false)))
	if name == "home":
		_refresh_home()
	elif name == "win":
		confetti.position = Vector2(size.x / 2.0, -10.0)
		confetti.emission_rect_extents = Vector2(size.x / 2.0, 4.0)
		confetti.restart()
		confetti.emitting = true

func _notification(what: int) -> void:
	if what == NOTIFICATION_WM_GO_BACK_REQUEST:
		if screens.has("home") and not screens.home.visible:
			_show("home")

func toast(text: String) -> void:
	toast_lbl.text = text
	toast_lbl.modulate.a = 1.0
	var tw := create_tween()
	tw.tween_interval(1.3)
	tw.tween_property(toast_lbl, "modulate:a", 0.0, 0.3)

func _on_setting(key: String) -> void:
	match key:
		"sound": cfg.sound = not cfg.sound
		"vib": cfg.vibrate = not cfg.vibrate
		"dots": cfg.dots = not cfg.dots
		"lang": cfg.lang = "en" if cfg.lang == "ar" else "ar"
	_save()
	board.show_dots = cfg.dots
	board.queue_redraw()
	_relocalize()

func _toggle_dots() -> void:
	_on_setting("dots")

func _on_reset() -> void:
	if not reset_armed:
		reset_armed = true
		settings_btns.reset.text = tx("sure")
		get_tree().create_timer(3.0).timeout.connect(func():
			reset_armed = false
			settings_btns.reset.text = tx("reset"))
		return
	reset_armed = false
	for k in ["level", "hints", "stars", "streak"]:
		cfg[k] = {"level": 1, "hints": 5, "stars": 0, "streak": 0}[k]
	cfg.skill = 0.0
	cfg.daily_done = ""
	cfg.last_day = ""
	_save()
	_relocalize()
	toast("OK")

# ---------- gameplay flow ----------

func _today() -> String:
	return Time.get_date_string_from_system()

func _streak() -> int:
	var yest := Time.get_date_string_from_unix_time(int(Time.get_unix_time_from_system()) - 86400)
	return int(cfg.streak) if cfg.last_day == _today() or cfg.last_day == yest else 0

func _params(lv: int, daily: bool) -> Dictionary:
	if daily:
		var s := _today().hash()
		return {"c": 18, "r": 24, "seed": s, "shape": 8 + s % 12}
	var n := 11 + int(floor(lv * 0.6 + float(cfg.skill) * 2.0)) + (-2 if lv % 5 == 0 else 0) + (4 if lv % 10 == 0 else 0)
	var c := clampi(n, 10, 24)
	var shape := 0
	if lv >= 3:
		shape = (lv * 7) % 20 if c >= 12 else (lv * 5) % 8
	return {"c": c, "r": mini(32, roundi(c * 1.3)), "seed": lv * 7919 + 13, "shape": shape}

func start_level(daily: bool) -> void:
	if daily and cfg.daily_done == _today():
		toast(tx("done"))
		return
	is_daily = daily
	level = int(cfg.level)
	if daily and cfg.last_day != _today():
		var yest := Time.get_date_string_from_unix_time(int(Time.get_unix_time_from_system()) - 86400)
		cfg.streak = int(cfg.streak) + 1 if cfg.last_day == yest else 1
		cfg.last_day = _today()
		_save()
	var p := _params(level, daily)
	board.load_level(LevelGen.generate(p.c, p.r, p.seed, p.shape, level))
	hearts = 3
	mistakes = 0
	_show("game")
	screens.game.set_meta("from", true)
	_refresh_hud()

func _refresh_hud() -> void:
	hud_title.text = tx("daily") if is_daily else tx("play") + " " + str(level)
	hud_diff.text = tx("easy" if board.cols <= 11 else ("normal" if board.cols <= 16 else "hard"))
	hud_left.text = "%d %s" % [board.remaining, tx("left")]
	hearts_ctl.setup(Rating.Kind.HEART, 3, hearts, 30.0, Color("ff4d5e"), ink.lerp(back.color, 0.8))
	hint_btn.text = "%s %d" % [tx("hint"), int(cfg.hints)]
	hint_btn.disabled = int(cfg.hints) < 1

func _on_escaped(streak: int, _remaining: int) -> void:
	_sfx(420.0 + minf(streak, 12.0) * 45.0, 0.12)
	_buzz(8)
	_refresh_hud()

func _on_blocked() -> void:
	hearts -= 1
	mistakes += 1
	_sfx(130.0, 0.3)
	_buzz(40)
	_refresh_hud()
	if hearts <= 0:
		board.interactive = false
		cfg.skill = maxf(float(cfg.skill) - 0.75, -2.0)
		_save()
		get_tree().create_timer(0.8).timeout.connect(func(): m_lose.show())

func _use_hint() -> void:
	if int(cfg.hints) < 1:
		toast(tx("nohint"))
		return
	if board.request_hint():
		cfg.hints = int(cfg.hints) - 1
		_save()
		_refresh_hud()

func _win() -> void:
	var stars := 3 if mistakes == 0 else (2 if mistakes == 1 else 1)
	cfg.stars = int(cfg.stars) + stars
	cfg.skill = clampf(float(cfg.skill) + (0.5 if mistakes == 0 else (-0.5 if mistakes > 1 else 0.0)), -2.0, 3.0)
	if is_daily:
		if cfg.daily_done != _today():
			cfg.daily_done = _today()
			cfg.hints = int(cfg.hints) + 2
	else:
		cfg.level = level + 1
		if int(cfg.level) % 3 == 0:
			cfg.hints = int(cfg.hints) + 1
	_save()
	var cell := minf(400.0 / board.cols, 520.0 / board.rows)
	picture.show_level(board.cols, board.rows, board.arrows, cell)
	win_stars.setup(Rating.Kind.STAR, 3, stars, 40.0, Color("ffd24a"), Color(1, 1, 1, 0.35))
	_buzz(30)
	for i in 4:
		get_tree().create_timer(0.09 * i).timeout.connect(_sfx.bind(523.0 * pow(1.26, i), 0.25))
	_show("win")

func _on_next() -> void:
	if is_daily:
		_show("home")
	else:
		start_level(false)

# ---------- feedback ----------

func _buzz(ms: int) -> void:
	if cfg.vibrate:
		Input.vibrate_handheld(ms)

func _sfx(freq: float, dur: float) -> void:
	if not cfg.sound:
		return
	var rate := 22050
	var n := int(rate * dur)
	var data := PackedByteArray()
	data.resize(n * 2)
	for i in n:
		var env := 1.0 - float(i) / n
		data.encode_s16(i * 2, int(sin(TAU * freq * i / rate) * env * 0.3 * 32767.0))
	var w := AudioStreamWAV.new()
	w.format = AudioStreamWAV.FORMAT_16_BITS
	w.mix_rate = rate
	w.data = data
	var p := players[next_player]
	next_player = (next_player + 1) % players.size()
	p.stream = w
	p.play()
