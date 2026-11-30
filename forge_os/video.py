"""FORGE-OS single-clip video inspection and FFmpeg rendering engine.

Claude makes the creative decision; this module validates and renders exactly one clip.
Requires ffmpeg/ffprobe on PATH. Optional speech recognition: pip install 'forge-os[video]'.
"""
from __future__ import annotations
import argparse, json, shutil, subprocess, tempfile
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
        except Exception as exc:
            transcription = {"available": False, "reason": str(exc)[:500]}
    report = {"source": relative_path, "video": info, "sampling_interval_seconds": interval,
              "frames": frames, "transcript": transcript, "transcription": transcription,
              "director_note": "Inspect the actual frame images and transcript. Choose exactly one coherent moment. Samples are not continuous playback; never infer unseen action."}
    report_path = out_dir / "analysis.json"
    report_path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    return {"analysis": str(report_path.relative_to(Path(root).resolve())), "frame_count": len(frames),
            "transcript_segments": len(transcript), "video": info, "frames": frames, "transcription": transcription}

def _srt_timestamp(seconds: float) -> str:
    ms = max(0, int(round(seconds * 1000)))
    hours, rem = divmod(ms, 3600000); minutes, rem = divmod(rem, 60000); secs, ms = divmod(rem, 1000)
    return f"{hours:02}:{minutes:02}:{secs:02},{ms:03}"

def validate_edit_spec(spec: dict, duration: float) -> dict:
    if not isinstance(spec, dict): raise ValueError("edit_spec must be a JSON object.")
    start, end = float(spec.get("start_sec", -1)), float(spec.get("end_sec", -1))
    if not (0 <= start < end <= duration): raise ValueError("start_sec/end_sec must define an interval inside the source video.")
    if end - start > MAX_CLIP_SECONDS: raise ValueError(f"One clip cannot exceed {MAX_CLIP_SECONDS} seconds.")
    aspect = spec.get("aspect_ratio", "9:16")
    if aspect not in {"9:16", "16:9", "1:1", "4:5"}: raise ValueError("Unsupported aspect_ratio.")
    captions = spec.get("captions", [])
    if not isinstance(captions, list) or len(captions) > 120: raise ValueError("captions must contain at most 120 items.")
    clean = []
    for item in captions:
        if not isinstance(item, dict) or not isinstance(item.get("text"), str): raise ValueError("Each caption needs text, start_sec, and end_sec.")
        a, b = float(item.get("start_sec", -1)), float(item.get("end_sec", -1))
        if not (0 <= a < b <= end-start): raise ValueError("Caption timestamps must be relative to the clip and within its duration.")
        clean.append({"text": item["text"][:240], "start_sec": a, "end_sec": b})
    music = spec.get("music_relative_path")
    if music is not None and (not isinstance(music, str) or len(music) > 500): raise ValueError("Invalid music_relative_path.")
    return {"start_sec": start, "end_sec": end, "aspect_ratio": aspect, "captions": clean,
            "hook_text": str(spec.get("hook_text", ""))[:100], "music_relative_path": music,
            "music_volume": max(0.0, min(float(spec.get("music_volume", .12)), .5)),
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
    video_filters = [
        f"scale={width}:{height}:force_original_aspect_ratio=increase",
        f"crop={width}:{height}", "setsar=1", "fps=30", "format=yuv420p"
    ]
    command = [
        _binary("ffmpeg"), "-hide_banner", "-loglevel", "error", "-y",
        "-ss", f"{spec['start_sec']:.3f}", "-i", str(source),
        "-t", f"{spec['end_sec'] - spec['start_sec']:.3f}"
    ]
    music = safe_path(root, spec["music_relative_path"]) if spec["music_relative_path"] else None
    if music:
        if not music.is_file():
            raise ValueError("Background music file does not exist.")
        command += ["-stream_loop", "-1", "-i", str(music)]

    with tempfile.TemporaryDirectory(prefix="forge-video-") as temp:
        if spec["captions"]:
            srt = Path(temp) / "captions.srt"
            rows = []
            for index, caption in enumerate(spec["captions"], 1):
                rows += [
                    str(index),
                    f"{_srt_timestamp(caption['start_sec'])} --> {_srt_timestamp(caption['end_sec'])}",
                    caption["text"].replace("\\n", " "), ""
                ]
            srt.write_text("\\n".join(rows), encoding="utf-8")
            subtitle_path = str(srt).replace("\\\\", "/").replace(":", "\\\\:")
            video_filters.append(
                f"subtitles='{subtitle_path}':force_style='FontName=Arial,FontSize=18,Bold=1,Outline=2,Shadow=1,Alignment=2,MarginV=150'"
            )
        if spec["hook_text"]:
            hook_file = Path(temp) / "hook.txt"
            hook_file.write_text(spec["hook_text"], encoding="utf-8")
            hook_path = str(hook_file).replace("\\\\", "/").replace(":", "\\\\:")
            video_filters.append(
                f"drawtext=textfile='{hook_path}':fontcolor=white:fontsize=58:borderw=4:"
                "bordercolor=black:x=(w-text_w)/2:y=h*0.12:enable='between(t,0,2.5)'"
            )

        command += [
            "-vf", ",".join(video_filters), "-c:v", "libx264",
            "-preset", "medium", "-crf", "19", "-movflags", "+faststart"
        ]
        if music and source_info["audio"]:
            command += [
                "-filter_complex",
                f"[0:a]loudnorm=I=-16:TP=-1.5:LRA=11[original];"
                f"[1:a]volume={spec['music_volume']}[music];"
                "[original][music]amix=inputs=2:duration=first:dropout_transition=2[aout]",
                "-map", "0:v:0", "-map", "[aout]", "-c:a", "aac", "-b:a", "192k"
            ]
        elif music:
            command += [
                "-filter_complex",
                f"[1:a]volume={spec['music_volume']},loudnorm=I=-16:TP=-1.5:LRA=11[aout]",
                "-map", "0:v:0", "-map", "[aout]", "-c:a", "aac", "-b:a", "192k"
            ]
        else:
            command += [
                "-map", "0:v:0", "-map", "0:a?", "-c:a", "aac", "-b:a", "192k"
            ]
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
