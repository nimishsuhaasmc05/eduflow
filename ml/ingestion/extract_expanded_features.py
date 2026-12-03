"""
Resumable Parallel Single-Pass Feature Extraction for Newly Discovered DAiSEE Clips (5,291 clips).
Extracts BOTH:
  - 50x1280 float16 EfficientNet-B0 embeddings (matching candidate_b_extraction_config.json)
  - 50x12 float32 MediaPipe kinematic sequences (matching daisee_sequences_50x12.npz)
Uses 6 parallel chunk workers with atomic writes, then merges with the preserved 3,633 clips.
"""

from concurrent.futures import ProcessPoolExecutor, as_completed
import json
import math
import os
import sys
import time
import cv2
import mediapipe as mp
from mediapipe.tasks import python as mp_python
from mediapipe.tasks.python import vision as mp_vision
import numpy as np
import pandas as pd
import timm
import torch

sys.path.insert(0, os.path.abspath("."))
from ml.daisee_rich_feature_extraction_v2 import (
    LEFT_EYE_LANDMARKS,
    RIGHT_EYE_LANDMARKS,
    MediaPipeFaceMeshExtractor as MPE,
)

CFG_PATH = "ml/experiments/candidate_b_frozen_effnet/candidate_b_extraction_config.json"
MANIFEST_PATH = "ml/data/expanded_daisee/expanded_manifest.csv"
OUT_DIR = "ml/data/expanded_daisee"
CHUNK_DIR = os.path.join(OUT_DIR, "chunks")
CHUNK_SIZE = 200
SEQ_LEN = 50
INTERVAL = 0.2
NUM_WORKERS = 6


def extract_one_clip(video_path: str, landmarker, model, mean: np.ndarray, std: np.ndarray):
    if not isinstance(video_path, str) or not os.path.exists(video_path):
        return None, None, None, "FILE_NOT_FOUND"
    cap = cv2.VideoCapture(video_path)
    if not cap.isOpened():
        return None, None, None, "VIDEO_OPEN_FAILED"
    fps = cap.get(cv2.CAP_PROP_FPS)
    if not fps or fps <= 0:
        fps = 30.0
    total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    if total_frames <= 0:
        cap.release()
        return None, None, None, "ZERO_FRAMES"

    target_indices = [min(int(round(i * INTERVAL * fps)), total_frames - 1) for i in range(SEQ_LEN)]
    needed = {}
    for step_i, f_idx in enumerate(target_indices):
        needed.setdefault(f_idx, []).append(step_i)

    max_idx = max(target_indices)
    crops_by_step = {}
    lms_by_step = {}
    dims_by_step = {}
    cur_idx = 0
    while cur_idx <= max_idx:
        ret, frame = cap.read()
        if not ret:
            break
        if cur_idx in needed:
            rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
            mp_img = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb)
            res = landmarker.detect(mp_img)
            if res.face_landmarks:
                lms = res.face_landmarks[0]
                h, w = rgb.shape[:2]
                xs = [lm.x for lm in lms]
                ys = [lm.y for lm in lms]
                x1, y1 = max(0, int(min(xs) * w)), max(0, int(min(ys) * h))
                x2, y2 = min(w, int(max(xs) * w)), min(h, int(max(ys) * h))
                mw, mh = int((x2 - x1) * 0.2), int((y2 - y1) * 0.2)
                x1, y1 = max(0, x1 - mw), max(0, y1 - mh)
                x2, y2 = min(w, x2 + mw), min(h, y2 + mh)
                crop = rgb[y1:y2, x1:x2]
                if crop.size > 0:
                    resized = cv2.resize(crop, (224, 224), interpolation=cv2.INTER_LINEAR).astype(np.float32) / 255.0
                    chw = np.transpose((resized - mean) / std, (2, 0, 1))
                    for step_i in needed[cur_idx]:
                        crops_by_step[step_i] = chw
                        lms_by_step[step_i] = lms
                        dims_by_step[step_i] = (w, h)
        cur_idx += 1
    cap.release()

    emb = np.zeros((SEQ_LEN, 1280), dtype=np.float16)
    kin = np.zeros((SEQ_LEN, 12), dtype=np.float32)
    mask = np.zeros((SEQ_LEN,), dtype=bool)

    valid_steps = sorted(crops_by_step.keys())
    if valid_steps:
        batch = torch.from_numpy(np.stack([crops_by_step[s] for s in valid_steps])).float()
        with torch.no_grad():
            feats = model.forward_features(batch)
            out = model.forward_head(feats, pre_logits=True).numpy().astype(np.float16)
        for idx, s in enumerate(valid_steps):
            emb[s] = out[idx]
            mask[s] = True

    prev_ear, prev_mar, prev_gaze, prev_yaw, prev_pitch, prev_roll = 0.0, 0.0, 0.0, 0.0, 0.0, 0.0
    had_prev = False
    loss_dur = 0.0
    for s in range(SEQ_LEN):
        if s in lms_by_step:
            lm = lms_by_step[s]
            w, h = dims_by_step[s]
            ear = (MPE._compute_ear(lm, LEFT_EYE_LANDMARKS) + MPE._compute_ear(lm, RIGHT_EYE_LANDMARKS)) / 2.0
            mar = MPE._compute_mar(lm)
            _, _, gaze_off = MPE._compute_gaze_components(lm)
            yaw, pitch, roll = MPE._estimate_head_pose(lm, w, h)
            if had_prev:
                d_ear = ear - prev_ear
                d_mar = mar - prev_mar
                d_gaze = gaze_off - prev_gaze
                v_head = math.sqrt((yaw - prev_yaw) ** 2 + (pitch - prev_pitch) ** 2 + (roll - prev_roll) ** 2)
            else:
                d_ear, d_mar, d_gaze, v_head = 0.0, 0.0, 0.0, 0.0
            prev_ear, prev_mar, prev_gaze, prev_yaw, prev_pitch, prev_roll = ear, mar, gaze_off, yaw, pitch, roll
            had_prev = True
            loss_dur = 0.0
            kin[s] = [ear, d_ear, mar, d_mar, gaze_off, d_gaze, yaw, pitch, roll, v_head, 1.0, 0.0]
        else:
            loss_dur += INTERVAL
            kin[s] = [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, loss_dur]

    status = "SUCCESS" if valid_steps else "NO_FACES_DETECTED"
    return emb, kin, mask, status


def process_chunk(c_idx: int, sub_records: list[dict], cfg: dict):
    torch.set_num_threads(2)
    c_npz = os.path.join(CHUNK_DIR, f"chunk_{c_idx:04d}.npz")
    c_csv = os.path.join(CHUNK_DIR, f"chunk_{c_idx:04d}.csv")
    if os.path.exists(c_npz) and os.path.exists(c_csv):
        return c_idx, 0.0, True

    state = torch.load(cfg["weights_path"], map_location="cpu", weights_only=False)
    state_dict = state.state_dict() if isinstance(state, torch.nn.Module) else state["state_dict"]
    model = timm.create_model(cfg["backbone"], num_classes=10, pretrained=False)
    model.load_state_dict(state_dict, strict=True)
    model.eval()
    for p in model.parameters():
        p.requires_grad = False

    base_options = mp_python.BaseOptions(model_asset_path=cfg["face_detector"]["model_asset"])
    options = mp_vision.FaceLandmarkerOptions(
        base_options=base_options,
        running_mode=mp_vision.RunningMode.IMAGE,
        num_faces=1,
        min_face_detection_confidence=0.5,
        min_face_presence_confidence=0.5,
    )
    landmarker = mp_vision.FaceLandmarker.create_from_options(options)
    mean = np.array(cfg["normalization"]["mean"], dtype=np.float32)
    std = np.array(cfg["normalization"]["std"], dtype=np.float32)

    t0 = time.perf_counter()
    n_c = len(sub_records)
    c_emb = np.zeros((n_c, SEQ_LEN, 1280), dtype=np.float16)
    c_kin = np.zeros((n_c, SEQ_LEN, 12), dtype=np.float32)
    c_mask = np.zeros((n_c, SEQ_LEN), dtype=bool)
    statuses, valid_cnts, lats = [], [], []

    for li, rec in enumerate(sub_records):
        tc = time.perf_counter()
        emb, kin, m, st = extract_one_clip(rec["video_path"], landmarker, model, mean, std)
        lats.append(round((time.perf_counter() - tc) * 1000.0, 2))
        statuses.append(st)
        if emb is not None:
            c_emb[li] = emb
            c_kin[li] = kin
            c_mask[li] = m
            valid_cnts.append(int(m.sum()))
        else:
            valid_cnts.append(0)

    tmp_npz = c_npz + ".tmp.npz"
    np.savez(tmp_npz, embeddings=c_emb, kinematics=c_kin, masks=c_mask)
    os.replace(tmp_npz, c_npz)

    sub_df = pd.DataFrame([{"clip_base": r["clip_base"], "subject_id": r["subject_id"]} for r in sub_records])
    sub_df["status"] = statuses
    sub_df["valid_frames"] = valid_cnts
    sub_df["latency_ms"] = lats
    tmp_csv = c_csv + ".tmp.csv"
    sub_df.to_csv(tmp_csv, index=False)
    os.replace(tmp_csv, c_csv)
    return c_idx, round(time.perf_counter() - t0, 1), False


def main():
    os.makedirs(CHUNK_DIR, exist_ok=True)
    cfg = json.load(open(CFG_PATH, encoding="utf-8"))
    manifest = pd.read_csv(MANIFEST_PATH, dtype={"clip_base": str})
    new_df = manifest[~manifest["in_preserved_3633"]].reset_index(drop=True)

    num_chunks = (len(new_df) + CHUNK_SIZE - 1) // CHUNK_SIZE
    print(f"Extracting {len(new_df)} new clips across {num_chunks} chunks using {NUM_WORKERS} workers...", flush=True)
    t_start = time.perf_counter()

    tasks = []
    for c_idx in range(num_chunks):
        s_i = c_idx * CHUNK_SIZE
        e_i = min((c_idx + 1) * CHUNK_SIZE, len(new_df))
        c_npz = os.path.join(CHUNK_DIR, f"chunk_{c_idx:04d}.npz")
        c_csv = os.path.join(CHUNK_DIR, f"chunk_{c_idx:04d}.csv")
        if os.path.exists(c_npz) and os.path.exists(c_csv):
            print(f"  Chunk {c_idx+1}/{num_chunks}: RESUMED", flush=True)
            continue
        recs = new_df.iloc[s_i:e_i][["clip_base", "subject_id", "video_path"]].to_dict(orient="records")
        tasks.append((c_idx, recs))

    if tasks:
        with ProcessPoolExecutor(max_workers=NUM_WORKERS) as ex:
            futs = [ex.submit(process_chunk, c_idx, recs, cfg) for c_idx, recs in tasks]
            for fut in as_completed(futs):
                c_idx, secs, skipped = fut.result()
                print(f"  Chunk {c_idx+1}/{num_chunks} finished in {secs}s (elapsed {time.perf_counter()-t_start:.1f}s)", flush=True)

    # Merge preserved 3,633 + 5,291 newly extracted clips in exact manifest order
    print("Merging preserved 3,633 + 5,291 new clips...", flush=True)
    old_eff = np.load("ml/experiments/candidate_b_frozen_effnet/data/daisee_effnet_b0_50x1280_fp16.npz", allow_pickle=True)
    old_seq = np.load("scratch/candidate_c_temporal_gru/data/daisee_sequences_50x12.npz", allow_pickle=True)
    old_eff_map = {str(c).replace(".avi", "").replace(".mp4", ""): i for i, c in enumerate(old_eff["clip_ids"])}
    old_seq_map = {str(c).replace(".avi", "").replace(".mp4", ""): i for i, c in enumerate(old_seq["clip_ids"])}

    new_eff_all, new_kin_all, new_mask_all, new_csv_all = [], [], [], []
    for c_idx in range(num_chunks):
        z = np.load(os.path.join(CHUNK_DIR, f"chunk_{c_idx:04d}.npz"))
        new_eff_all.append(z["embeddings"])
        new_kin_all.append(z["kinematics"])
        new_mask_all.append(z["masks"])
        new_csv_all.append(pd.read_csv(os.path.join(CHUNK_DIR, f"chunk_{c_idx:04d}.csv"), dtype={"clip_base": str}))

    new_eff_cat = np.concatenate(new_eff_all, axis=0)
    new_kin_cat = np.concatenate(new_kin_all, axis=0)
    new_mask_cat = np.concatenate(new_mask_all, axis=0)
    new_meta_cat = pd.concat(new_csv_all, ignore_index=True)
    new_idx_map = {cb: i for i, cb in enumerate(new_df["clip_base"])}

    N = len(manifest)
    full_eff = np.zeros((N, SEQ_LEN, 1280), dtype=np.float16)
    full_kin = np.zeros((N, SEQ_LEN, 12), dtype=np.float32)
    full_mask = np.zeros((N, SEQ_LEN), dtype=bool)

    for i, row in manifest.iterrows():
        cb = row["clip_base"]
        if row["in_preserved_3633"]:
            oi_e = old_eff_map[cb]
            oi_s = old_seq_map[cb]
            full_eff[i] = old_eff["embeddings"][oi_e]
            full_kin[i] = old_seq["features"][oi_s]
            full_mask[i] = old_eff["masks"][oi_e]
        else:
            ni = new_idx_map[cb]
            full_eff[i] = new_eff_cat[ni]
            full_kin[i] = new_kin_cat[ni]
            full_mask[i] = new_mask_cat[ni]

    np.savez(
        os.path.join(OUT_DIR, "expanded_effnet_b0_50x1280_fp16.npz"),
        embeddings=full_eff,
        masks=full_mask,
        clip_ids=manifest["clip_base"].to_numpy(),
        subject_ids=manifest["subject_id"].to_numpy(),
    )
    np.savez(
        os.path.join(OUT_DIR, "expanded_sequences_50x12.npz"),
        features=full_kin,
        masks=full_mask,
        clip_ids=manifest["clip_base"].to_numpy(),
        subject_ids=manifest["subject_id"].to_numpy(),
    )
    new_meta_cat.to_csv(os.path.join(OUT_DIR, "new_clips_extraction_log.csv"), index=False)

    summary = {
        "total_clips": N,
        "preserved_clips": int(manifest["in_preserved_3633"].sum()),
        "newly_extracted_clips": int((~manifest["in_preserved_3633"]).sum()),
        "new_clips_status_counts": new_meta_cat["status"].value_counts().to_dict(),
        "mean_valid_frame_ratio": round(float(full_mask.mean()), 5),
        "nan_count_eff": int(np.isnan(full_eff).sum()),
        "nan_count_kin": int(np.isnan(full_kin).sum()),
        "elapsed_sec": round(time.perf_counter() - t_start, 2),
    }
    with open(os.path.join(OUT_DIR, "feature_extraction_summary.json"), "w", encoding="utf-8") as f:
        json.dump(summary, f, indent=2)
    print("DONE:", json.dumps(summary, indent=2), flush=True)


if __name__ == "__main__":
    main()
