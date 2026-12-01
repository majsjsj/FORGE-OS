"""FORGE-OS single-clip video inspection and FFmpeg rendering engine.

Claude makes the creative decision; this module validates and renders exactly one clip.
Requires ffmpeg/ffprobe on PATH. Optional speech recognition: pip install 'forge-os[video]'.
"""
from __future__ import annotations

import argparse
import json
import math
import shutil
import subprocess
import tempfile
from pathlib import Path

from forge_os.core.safety import safe_path

VIDEO_EXTENSIONS = {".mp4", ".mov", ".mkv", ".webm", ".m4v"}
MAX_CLIP_SECONDS = 180


def _binary(name: str) -> str:
    found = shutil.which(name)
    if not found:
        raise RuntimeError(f"{name} is required. Install FFmpeg and ensure it is on PATH.")
    return found

def _run(command: list[str], timeout: int = 1800) -> subprocess.CompletedProcess:
    try:
        result = subprocess.run(command, capture_output=True, text=True, timeout=timeout, check=False)
    except subprocess.TimeoutExpired as exc:
        raise RuntimeError(f"Video operation exceeded {timeout} seconds.") from exc
    if result.returncode:
        raise RuntimeError((result.stderr or result.stdout or "FFmpeg operation failed.")[-5000:])
    return result

def probe_video(path: Path) -> dict:
    result = _run([_binary("ffprobe"), "-v", "error", "-show_streams", "-show_format", "-of", "json", str(path)], 60)
    data = json.loads(result.stdout)
    streams = data.get("streams", [])
    video = next((s for s in streams if s.get("codec_type") == "video"), None)
    audio = next((s for s in streams if s.get("codec_type") == "audio"), None)
    if not video: raise ValueError("The selected file does not contain a video stream.")
    duration = float(data.get("format", {}).get("duration") or video.get("duration") or 0)
    if duration <= 0: raise ValueError("Could not determine video duration.")
    return {"duration_seconds": round(duration, 3), "width": int(video.get("width") or 0),
            "height": int(video.get("height") or 0), "fps": video.get("avg_frame_rate"),
            "video_codec": video.get("codec_name"), "audio": bool(audio),
            "audio_codec": audio.get("codec_name") if audio else None, "size_bytes": path.stat().st_size}

def inspect_video(root: str, relative_path: str, interval_seconds: int = 8,
                  max_frames: int = 120, transcribe: bool = True) -> dict:
    """Extract timestamped keyframes and optional Whisper transcript for director review."""
    source = safe_path(root, relative_path)
    if not source.is_file() or source.suffix.lower() not in VIDEO_EXTENSIONS:
        raise ValueError("Source must be a supported video file inside the workspace.")
    interval, cap = max(2, min(int(interval_seconds), 60)), max(1, min(int(max_frames), 240))
    info = probe_video(source)
    # Increase the interval when necessary so sampling covers the full source, not just its opening.
    interval = max(interval, math.ceil(info["duration_seconds"] / cap))
    out_dir = safe_path(root, f"video-analysis/{source.stem}", for_write=True)
    frames_dir = out_dir / "frames"
    frames_dir.mkdir(parents=True, exist_ok=True)
    for old in frames_dir.glob("frame_*.jpg"): old.unlink()
    _run([_binary("ffmpeg"), "-hide_banner", "-loglevel", "error", "-y", "-i", str(source),
          "-vf", f"fps=1/{interval},scale=640:-2", "-frames:v", str(cap), "-q:v", "4",
          str(frames_dir / "frame_%05d.jpg")], 900)
    frames = [{"timestamp_seconds": i * interval, "timestamp": f"{(i*interval)//60:02d}:{(i*interval)%60:02d}",
               "path": str(p.relative_to(Path(root).resolve()))}
              for i, p in enumerate(sorted(frames_dir.glob("frame_*.jpg")))]
    if not frames: raise RuntimeError("FFmpeg did not produce any keyframes.")
    transcript, transcription = [], "not_requested"
    if transcribe:
        try:
            from faster_whisper import WhisperModel
            model = WhisperModel("small", device="cpu", compute_type="int8")
            segments, language = model.transcribe(str(source), beam_size=3, vad_filter=True)
            transcript = [{"start": round(s.start, 2), "end": round(s.end, 2), "text": s.text.strip()} for s in segments]
            transcription = {"available": True, "language": language.language}
        except ImportError:
            transcription = {"available": False, "reason": "Install pip install 'forge-os[video]'."}
        except (RuntimeError, ValueError, OSError) as exc:
            transcription = {"available": False, "reason": str(exc)[:500]}
    report = {"source": relative_path, "video": info, "sampling_interval_seconds": interval,
              "frames": frames, "transcript": transcript, "transcription": transcription,
              "director_note": "Inspect the actual frame images and transcript. Choose exactly one coherent moment. Samples are not continuous playback; never infer unseen action."}
    report_path = out_dir / "analysis.json"
    report_path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    return {"analysis": str(report_path.relative_to(Path(root).resolve())), "frame_count": len(frames),
            "transcript_segments": len(transcript), "video": info, "frames": frames, "transcription": transcription}

def _srt_timestamp(seconds: float) -> str:
    ms = max(0, round(seconds * 1000))
    hours, rem = divmod(ms, 3600000); minutes, rem = divmod(rem, 60000); secs, ms = divmod(rem, 1000)
    return f"{hours:02}:{minutes:02}:{secs:02},{ms:03}"

def _finite_number(value, field: str, default: float | None = None) -> float:
    try:
        number = float(value if value is not None else default)
    except (TypeError, ValueError) as exc:
        raise ValueError(f"{field} must be a finite number.") from exc
    if not math.isfinite(number):
        raise ValueError(f"{field} must be a finite number.")
    return number


def validate_edit_spec(spec: dict, duration: float) -> dict:
    if not isinstance(spec, dict): raise TypeError("edit_spec must be a JSON object.")
    start = _finite_number(spec.get("start_sec", -1), "start_sec")
    end = _finite_number(spec.get("end_sec", -1), "end_sec")
    if not (0 <= start < end <= duration): raise ValueError("start_sec/end_sec must define an interval inside the source video.")
    if end - start > MAX_CLIP_SECONDS: raise ValueError(f"One clip cannot exceed {MAX_CLIP_SECONDS} seconds.")
    aspect = spec.get("aspect_ratio", "9:16")
    if aspect not in {"9:16", "16:9", "1:1", "4:5"}: raise ValueError("Unsupported aspect_ratio.")
    captions = spec.get("captions", [])
    if not isinstance(captions, list) or len(captions) > 240: raise ValueError("captions must contain at most 240 items.")
    clean = []
    for item in captions:
        if not isinstance(item, dict) or not isinstance(item.get("text"), str): raise TypeError("Each caption needs text, start_sec, and end_sec.")
        a = _finite_number(item.get("start_sec", -1), "caption start_sec")
        b = _finite_number(item.get("end_sec", -1), "caption end_sec")
        if not (0 <= a < b <= end-start): raise ValueError("Caption timestamps must be relative to the clip and within its duration.")
        emoji = item.get("emoji")
        if emoji is not None and emoji not in {"😊", "😒", "😳", "🔥", "😂", "💀", "😱", "💪", "🚗"}:
            raise ValueError("Caption emoji must be one of the supported expressive emoji.")
        color = item.get("color", "white")
        palette = {"white": "white", "yellow": "0xFFD54A", "red": "0xFF5D6C",
                   "cyan": "0x49E6FF", "green": "0x6CE5A8"}
        if color not in palette:
            raise ValueError("Caption color must be white, yellow, red, cyan, or green.")
        pop = item.get("pop", False)
        if not isinstance(pop, bool):
            raise TypeError("Caption pop must be a boolean.")
        clean.append({"text": item["text"][:240], "start_sec": a, "end_sec": b,
                      "emoji": emoji, "color": palette[color], "pop": pop})
    music = spec.get("music_relative_path")
    if music is not None and (not isinstance(music, str) or len(music) > 500):
        raise ValueError("Invalid music_relative_path.")
    effects = spec.get("sound_effects", [])
    if not isinstance(effects, list) or len(effects) > 12:
        raise ValueError("sound_effects must contain at most 12 items.")
    clean_effects = []
    for effect in effects:
        if not isinstance(effect, dict) or not isinstance(effect.get("relative_path"), str):
            raise TypeError("Each sound effect needs a relative_path.")
        at = _finite_number(effect.get("start_sec", -1), "sound effect start_sec")
        volume = _finite_number(effect.get("volume", 0.8), "sound effect volume")
        if not (0 <= at < end-start) or not (0 <= volume <= 2):
            raise ValueError("Sound effect start_sec/volume is outside the allowed range.")
        clean_effects.append({"relative_path": effect["relative_path"], "start_sec": at, "volume": volume})
    fade_in = max(0.0, min(_finite_number(spec.get("fade_in_sec", 0.12), "fade_in_sec"), 2.0))
    fade_out = max(0.0, min(_finite_number(spec.get("fade_out_sec", 0.25), "fade_out_sec"), 2.0))
    music_volume = max(0.0, min(_finite_number(spec.get("music_volume", .12), "music_volume"), .5))
    return {"start_sec": start, "end_sec": end, "aspect_ratio": aspect, "captions": clean,
            "hook_text": str(spec.get("hook_text", ""))[:100], "music_relative_path": music,
            "music_volume": music_volume,
            "sound_effects": clean_effects, "fade_in_sec": fade_in, "fade_out_sec": fade_out,
            "output_name": str(spec.get("output_name", "forge-final-short"))[:80]}

def render_single_clip(root: str, source_relative_path: str, output_relative_path: str,
                       edit_spec: dict, *, approved: bool = False) -> dict:
    """Render exactly one clip from a Claude-authored edit decision."""
    if approved is not True:
        raise PermissionError("Rendering not started. Set approved=True after reviewing the edit decision.")
    source = safe_path(root, source_relative_path)
    output = safe_path(root, output_relative_path, for_write=True)
    if not source.is_file() or source.suffix.lower() not in VIDEO_EXTENSIONS:
        raise ValueError("Unsupported source video.")
    if output.suffix.lower() != ".mp4" or output == source:
        raise ValueError("Output must be a separate .mp4 inside the workspace.")
    source_info = probe_video(source)
    spec = validate_edit_spec(edit_spec, source_info["duration_seconds"])
    if output.exists():
        raise FileExistsError("Output already exists. Choose a new output path; previous exports are never overwritten.")
    output.parent.mkdir(parents=True, exist_ok=True)

    sizes = {"9:16": (1080, 1920), "16:9": (1920, 1080),
             "1:1": (1080, 1080), "4:5": (1080, 1350)}
    width, height = sizes[spec["aspect_ratio"]]
    duration = spec["end_sec"] - spec["start_sec"]
    # A vertical social export must preserve the complete gameplay frame and facecam.
    # Fill the portrait canvas with a dark, blurred duplicate, then center the full landscape frame.
    if spec["aspect_ratio"] == "9:16":
        video_graph = [
            "[0:v]split=2[vbg0][vfg0]",
            f"[vbg0]scale={width}:{height}:force_original_aspect_ratio=increase,crop={width}:{height},boxblur=18:2,eq=brightness=-0.28:saturation=0.78[vbg]",
            f"[vfg0]scale={width}:{height}:force_original_aspect_ratio=decrease[vfg]",
            "[vbg][vfg]overlay=(W-w)/2:(H-h)/2:shortest=1,setsar=1,fps=30,format=yuv420p[vbase]",
        ]
    else:
        video_graph = [
            f"[0:v]scale={width}:{height}:force_original_aspect_ratio=increase,crop={width}:{height},setsar=1,fps=30,format=yuv420p[vbase]"
        ]
    video_filters = []
    if spec["fade_in_sec"]:
        video_filters.append(f"fade=t=in:st=0:d={spec['fade_in_sec']}")
    if spec["fade_out_sec"]:
        video_filters.append(f"fade=t=out:st={max(0, duration-spec['fade_out_sec']):.3f}:d={spec['fade_out_sec']}")

    command = [
        _binary("ffmpeg"), "-hide_banner", "-loglevel", "error", "-y",
        "-ss", f"{spec['start_sec']:.3f}", "-i", str(source)
    ]
    audio_inputs = []
    music = safe_path(root, spec["music_relative_path"]) if spec["music_relative_path"] else None
    if music:
        if not music.is_file():
            raise ValueError("Background music file does not exist.")
        command += ["-stream_loop", "-1", "-i", str(music)]
        audio_inputs.append((1, spec["music_volume"], 0.0, "music"))

    next_input = 2 if music else 1
    for effect in spec["sound_effects"]:
        effect_path = safe_path(root, effect["relative_path"])
        if not effect_path.is_file():
            raise ValueError("Sound effect file does not exist: " + effect["relative_path"])
        command += ["-i", str(effect_path)]
        audio_inputs.append((next_input, effect["volume"], effect["start_sec"], "sfx"))
        next_input += 1


    with tempfile.TemporaryDirectory(prefix="forge-video-") as temp:
        emoji_assets = []
        if spec["captions"]:
            # Render all word-timed captions through one libass filter. This avoids
            # building dozens of full-frame drawtext filters for a single short.
            def ass_time(seconds: float) -> str:
                centiseconds = max(0, round(seconds * 100))
                hours, rem = divmod(centiseconds, 360000)
                minutes, rem = divmod(rem, 6000)
                secs, cs = divmod(rem, 100)
                return f"{hours}:{minutes:02d}:{secs:02d}.{cs:02d}"

            ass_rows = [
                "[Script Info]",
                "ScriptType: v4.00+",
                "PlayResX: 1080",
                "PlayResY: 1920",
                "WrapStyle: 2",
                "ScaledBorderAndShadow: yes",
                "",
                "[V4+ Styles]",
                "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
                "Style: Default,DejaVu Sans,66,&H00FFFFFF,&H000000FF,&H00000000,&H64000000,-1,0,0,0,100,100,0,0,1,3,2,5,40,40,0,1",
                "",
                "[Events]",
                "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
            ]
            color_map = {
                "white": "&H00FFFFFF", "yellow": "&H004AD5FF",
                "cyan": "&H00FFE649", "red": "&H006C5DFF",
                "green": "&H00A8E56C",
            }
            for caption in spec["captions"]:
                color = caption["color"]
                if color.startswith("0x") and len(color) == 8:
                    rgb = color[2:]
                    color = f"&H00{rgb[4:6]}{rgb[2:4]}{rgb[0:2]}"
                else:
                    color = color_map.get(color, "&H00FFFFFF")
                tags = f"\\an5\\pos(540,1440)\\bord3\\shad2\\blur0.25\\c{color}"
                if caption["pop"]:
                    tags += "\\fscx84\\fscy84\\t(0,120,\\fscx112\\fscy112)\\t(120,190,\\fscx100\\fscy100)"
                text_value = caption["text"].replace("\\\\", "\\\\\\\\").replace("{", "\\{").replace("}", "\\}")
                ass_rows.append(
                    f"Dialogue: 0,{ass_time(caption['start_sec'])},{ass_time(caption['end_sec'])},Default,,0,0,0,,{{{tags}}}{text_value}"
                )
            ass_file = Path(temp) / "captions.ass"
            ass_file.write_text("\\n".join(ass_rows) + "\\n", encoding="utf-8")
            ass_path = str(ass_file).replace("\\\\", "/").replace(":", "\\\\:")
            video_filters.append(f"ass=filename='{ass_path}'")
            for index, caption in enumerate(spec["captions"], 1):
                if caption.get("emoji"):
                    from PIL import Image, ImageDraw, ImageFont
                    emoji_font_path = Path("/usr/share/fonts/truetype/noto/NotoColorEmoji.ttf")
                    if not emoji_font_path.is_file():
                        raise RuntimeError("Noto Color Emoji font is required for emoji overlays.")
                    emoji_font = ImageFont.truetype(str(emoji_font_path), 109)
                    canvas = Image.new("RGBA", (256, 160), (0, 0, 0, 0))
                    draw = ImageDraw.Draw(canvas)
                    draw.text((8, 0), caption["emoji"], font=emoji_font, embedded_color=True)
                    bounds = canvas.getbbox()
                    if bounds:
                        emoji_image = canvas.crop(bounds).resize((112, 112), Image.Resampling.LANCZOS)
                    else:
                        emoji_image = canvas
                    emoji_path = Path(temp) / f"emoji_{index:03d}.png"
                    emoji_image.save(emoji_path)
                    emoji_assets.append((emoji_path, caption["start_sec"], caption["end_sec"]))
        if spec["hook_text"]:
            hook_file = Path(temp) / "hook.txt"
            hook_file.write_text(spec["hook_text"], encoding="utf-8")
            hook_path = str(hook_file).replace("\\", "/").replace(":", "\\:")
            video_filters.append(
                f"drawtext=textfile='{hook_path}':font='DejaVu Sans':fontcolor=white:fontsize=58:borderw=4:"
                "bordercolor=black:x=(w-text_w)/2:y=h*0.12:enable='between(t,0,2.5)':text_shaping=1"
            )

        video_base_label = "vbase"
        graph = video_graph + ["[vbase]" + (",".join(video_filters) if video_filters else "null") + "[vpreemoji]"]
        video_base_label = "vpreemoji"
        for index, (emoji_path, emoji_start, emoji_end) in enumerate(emoji_assets, 1):
            input_index = next_input
            command += ["-loop", "1", "-framerate", "30", "-i", str(emoji_path)]
            next_input += 1
            emoji_label = f"emoji{index}"
            output_label = f"vemoji{index}"
            graph.append(f"[{input_index}:v]scale=112:112,format=rgba[{emoji_label}]")
            graph.append(
                f"[{video_base_label}][{emoji_label}]overlay=x=W*0.78:y=H*0.72:"
                f"eof_action=pass:enable='between(t,{emoji_start:.3f},{emoji_end:.3f})'[{output_label}]"
            )
            video_base_label = output_label
        graph.append(f"[{video_base_label}]null[vout]")
        command += ["-t", f"{duration:.3f}"]
        command += [
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "19",
            "-pix_fmt", "yuv420p", "-movflags", "+faststart"
        ]
        if source_info["audio"] or audio_inputs:
            audio_graph = []
            labels = []
            if source_info["audio"]:
                audio_graph.append("[0:a]loudnorm=I=-16:TP=-1.5:LRA=11[base]")
            else:
                audio_graph.append(f"anullsrc=r=48000:cl=stereo:d={duration:.3f}[base]")
            labels.append("[base]")
            for index, (input_index, volume, offset, kind) in enumerate(audio_inputs, 1):
                label = f"[track{index}]"
                delay = int(offset * 1000)
                audio_graph.append(f"[{input_index}:a]volume={volume},adelay={delay}|{delay}{label}")
                labels.append(label)
            mix = "".join(labels) + f"amix=inputs={len(labels)}:duration=first:dropout_transition=2"
            if spec["fade_in_sec"]:
                mix += f",afade=t=in:st=0:d={spec['fade_in_sec']}"
            if spec["fade_out_sec"]:
                mix += f",afade=t=out:st={max(0, duration-spec['fade_out_sec']):.3f}:d={spec['fade_out_sec']}"
            audio_graph.append(mix + "[aout]")
            graph.extend(audio_graph)
            command += ["-filter_complex", ";".join(graph),
                        "-map", "[vout]", "-map", "[aout]", "-c:a", "aac", "-b:a", "192k"]
        else:
            command += ["-filter_complex", ";".join(graph),
                        "-map", "[vout]", "-an"]
        command.append(str(output))
        _run(command, 1800)

    if not output.is_file() or output.stat().st_size == 0:
        raise RuntimeError("No output video was produced.")
    final = probe_video(output)
    return {
        "rendered": True, "single_clip": True, "source": source_relative_path,
        "output": str(output.relative_to(Path(root).resolve())),
        "start_sec": spec["start_sec"], "end_sec": spec["end_sec"],
        "duration_seconds": round(spec["end_sec"] - spec["start_sec"], 3),
        "resolution": f"{width}x{height}", "size_bytes": output.stat().st_size,
        "video": final
    }

def main():
    parser = argparse.ArgumentParser(description="FORGE-OS single-clip renderer")
    parser.add_argument("--root", required=True); parser.add_argument("--source", required=True)
    parser.add_argument("--spec", required=True); parser.add_argument("--output", required=True)
    args = parser.parse_args(); root = str(Path(args.root).resolve())
    spec = json.loads(safe_path(root, args.spec).read_text(encoding="utf-8"))
    print(json.dumps(render_single_clip(root, args.source, args.output, spec, approved=True), ensure_ascii=False, indent=2))

if __name__ == "__main__": main()
