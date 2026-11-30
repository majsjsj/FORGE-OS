import pytest

from forge_os.video import validate_edit_spec


def test_valid_single_clip_spec():
    spec = validate_edit_spec({"start_sec": 10, "end_sec": 35, "aspect_ratio": "9:16",
        "hook_text": "WAIT FOR IT", "captions": [{"text": "Look!", "start_sec": 0, "end_sec": 2.4}]}, 100)
    assert spec["start_sec"] == 10 and spec["end_sec"] == 35
    assert spec["aspect_ratio"] == "9:16" and len(spec["captions"]) == 1

@pytest.mark.parametrize("spec,duration", [
    ({"start_sec": -1, "end_sec": 10}, 100),
    ({"start_sec": 20, "end_sec": 10}, 100),
    ({"start_sec": 0, "end_sec": 181}, 200),
    ({"start_sec": 0, "end_sec": 10, "aspect_ratio": "3:2"}, 100),
    ({"start_sec": 0, "end_sec": 10, "captions": [{"text": "x", "start_sec": 9, "end_sec": 12}]}, 100),
])
def test_reject_invalid_edit_specs(spec, duration):
    with pytest.raises(ValueError): validate_edit_spec(spec, duration)


def test_sound_effects_and_fades_are_validated():
    spec = validate_edit_spec({
        "start_sec": 0, "end_sec": 20,
        "sound_effects": [{"relative_path": "sfx/whoosh.wav", "start_sec": 2.5, "volume": 0.7}],
        "fade_in_sec": 0.2, "fade_out_sec": 0.3
    }, 40)
    assert spec["sound_effects"][0]["start_sec"] == 2.5
    assert spec["fade_in_sec"] == 0.2


def test_invalid_sound_effect_is_rejected():
    with pytest.raises(ValueError):
        validate_edit_spec({
            "start_sec": 0, "end_sec": 20,
            "sound_effects": [{"relative_path": "sfx.wav", "start_sec": 21, "volume": 1}]
        }, 40)



@pytest.mark.parametrize("field,value", [
    ("start_sec", float("nan")),
    ("end_sec", float("nan")),
    ("start_sec", float("inf")),
    ("end_sec", float("-inf")),
    ("music_volume", float("nan")),
    ("fade_in_sec", float("inf")),
    ("fade_out_sec", float("nan")),
])
def test_reject_non_finite_edit_spec_numbers(field, value):
    spec = {"start_sec": 0, "end_sec": 10}
    spec[field] = value
    with pytest.raises(ValueError, match="finite number"):
        validate_edit_spec(spec, 20)


@pytest.mark.parametrize("field,value", [
    ("start_sec", float("nan")),
    ("end_sec", float("inf")),
    ("volume", float("nan")),
])
def test_reject_non_finite_sound_effect_numbers(field, value):
    effect = {"relative_path": "sfx/whoosh.wav", "start_sec": 1, "volume": 0.8}
    effect[field] = value
    with pytest.raises(ValueError, match="finite number"):
        validate_edit_spec({
            "start_sec": 0, "end_sec": 10, "sound_effects": [effect]
        }, 20)


@pytest.mark.parametrize("field,value", [
    ("start_sec", float("nan")),
    ("end_sec", float("inf")),
])
def test_reject_non_finite_caption_numbers(field, value):
    caption = {"text": "Watch this", "start_sec": 0, "end_sec": 2}
    caption[field] = value
    with pytest.raises(ValueError, match="finite number"):
        validate_edit_spec({
            "start_sec": 0, "end_sec": 10, "captions": [caption]
        }, 20)
