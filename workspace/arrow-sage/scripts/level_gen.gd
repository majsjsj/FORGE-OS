class_name LevelGen
extends RefCounted
## Pure level logic. Pipeline: silhouette mask -> snake path cover (no gaps) -> peel order.
## The peel order is a proof of solvability: each arrow is released with a clear ray to the edge.

const DIRS: Array[Vector2i] = [Vector2i(0, -1), Vector2i(1, 0), Vector2i(0, 1), Vector2i(-1, 0)]

static func generate(cols: int, rows: int, seed_value: int, shape: int, level: int) -> Dictionary:
	var rng := RandomNumberGenerator.new()
	rng.seed = seed_value
	var n := cols * rows
	var mask := PackedByteArray()
	mask.resize(n)
	var cells := 0
	for i in n:
		var u := (float(i % cols) + 0.5) / cols * 2.0 - 1.0
		var v := (float(i / cols) + 0.5) / rows * 2.0 - 1.0
		if Shapes.contains(shape, u, v):
			mask[i] = 1
			cells += 1
	if cells < 20:
		mask.fill(1)
		cells = n
	var paths := _cover(mask.duplicate(), cols, rows, cells, level, rng)
	return _peel(paths, mask, cols, rows, rng)

static func _neighbours(free: PackedByteArray, i: int, cols: int, rows: int) -> Array:
	var out: Array = []
	var x := i % cols
	var y := i / cols
	for d in DIRS:
		var nx := x + d.x
		var ny := y + d.y
		if nx >= 0 and ny >= 0 and nx < cols and ny < rows and free[ny * cols + nx] == 1:
			out.append(ny * cols + nx)
	return out

static func _adjacent(a: int, b: int, cols: int) -> bool:
	return (absi(a - b) == 1 and a / cols == b / cols) or absi(a - b) == cols

## Warnsdorff-style random walks: start in the tightest corner, prefer low-degree cells and turns.
static func _cover(free: PackedByteArray, cols: int, rows: int, cells: int, level: int, rng: RandomNumberGenerator) -> Array:
	var paths: Array = []
	var rest := cells
	var longest := mini(9, 4 + level / 8)
	while rest > 0:
		var best := -1
		var best_degree := 99.0
		for i in free.size():
			if free[i] == 1:
				var degree := float(_neighbours(free, i, cols, rows).size()) + rng.randf() * 0.9
				if degree < best_degree:
					best_degree = degree
					best = i
		var path: Array = [best]
		free[best] = 0
		rest -= 1
		var target := 2 + rng.randi() % maxi(longest - 1, 1)
		while path.size() < target:
			var cur: int = path[path.size() - 1]
			var options := _neighbours(free, cur, cols, rows)
			if options.is_empty():
				break
			var pick := -1
			var pick_score := 99.0
			for nx in options:
				var turn := 0.0
				if path.size() > 1 and nx - cur != cur - int(path[path.size() - 2]):
					turn = -0.6
				var score := float(_neighbours(free, nx, cols, rows).size()) + rng.randf() * 1.6 + turn
				if score < pick_score:
					pick_score = score
					pick = nx
			path.append(pick)
			free[pick] = 0
			rest -= 1
		paths.append(path)
	# Merge stray single cells into a neighbouring path end.
	for single in paths.duplicate():
		if single.size() != 1:
			continue
		for other in paths:
			if other.size() < 2 or other.size() >= longest + 3:
				continue
			if _adjacent(other[other.size() - 1], single[0], cols):
				other.append(single[0])
				paths.erase(single)
				break
			elif _adjacent(other[0], single[0], cols):
				other.insert(0, single[0])
				paths.erase(single)
				break
	return paths

static func _dir_of(path: Array, cols: int) -> int:
	var a: int = path[path.size() - 2]
	var b: int = path[path.size() - 1]
	return DIRS.find(Vector2i(b % cols - a % cols, b / cols - a / cols))

static func _clear(path: Array, dir: int, id: int, occ: PackedInt32Array, cols: int, rows: int) -> bool:
	var head: int = path[path.size() - 1]
	var x := head % cols
	var y := head / cols
	while true:
		x += DIRS[dir].x
		y += DIRS[dir].y
		if x < 0 or y < 0 or x >= cols or y >= rows:
			return true
		var o := occ[y * cols + x]
		if o >= 0 and o != id:
			return false
	return true

static func _peel(paths: Array, mask: PackedByteArray, cols: int, rows: int, rng: RandomNumberGenerator) -> Dictionary:
	var n := cols * rows
	var occ := PackedInt32Array()
	occupied_init(occ, n)
	var alive := {}
	for i in paths.size():
		alive[i] = true
		for cell in paths[i]:
			occ[cell] = i
	var order: Array = []
	while not alive.is_empty():
		var cands: Array = []
		for i in alive.keys():
			var p: Array = paths[i]
			if p.size() == 1:
				for d in 4:
					if _clear(p, d, i, occ, cols, rows):
						cands.append([i, p, d])
			else:
				var q := p.duplicate()
				q.reverse()
				var dp := _dir_of(p, cols)
				var dq := _dir_of(q, cols)
				if _clear(p, dp, i, occ, cols, rows):
					cands.append([i, p, dp])
				if _clear(q, dq, i, occ, cols, rows):
					cands.append([i, q, dq])
		if cands.is_empty():
			# Stuck: free the top-most remaining cell as a single arrow pointing up (always clear).
			var top := -1
			for k in n:
				if occ[k] >= 0:
					top = k
					break
			var owner: int = occ[top]
			var whole: Array = paths[owner]
			var at := whole.find(top)
			paths[owner] = [top]
			for part in [whole.slice(0, at), whole.slice(at + 1)]:
				if part.size() > 0:
					paths.append(part)
					alive[paths.size() - 1] = true
					for cell in part:
						occ[cell] = paths.size() - 1
			continue
		var choice: Array = cands[rng.randi() % cands.size()]
		order.append({"p": choice[1], "d": choice[2], "id": order.size()})
		for cell in choice[1]:
			occ[cell] = -1
		alive.erase(choice[0])
	var final_occ := PackedInt32Array()
	occupied_init(final_occ, n)
	for a in order:
		for cell in a.p:
			final_occ[cell] = a.id
	return {"c": cols, "r": rows, "arrows": order, "occ": final_occ, "mask": mask}

static func occupied_init(arr: PackedInt32Array, n: int) -> void:
	arr.resize(n)
	arr.fill(-1)
