"""
Standalone Fast Merge & Integrity Verification for Expanded DAiSEE Features (8,924 clips).

Loads the preserved 3,633-clip caches into memory ONCE before indexing, concatenates all 27
newly extracted chunks (5,291 clips), aligns everything in exact expanded_manifest.csv order,
saves the merged .npz archives, extraction log, summary JSON, and runs comprehensive
on-disk integrity verification written to merge_integrity_report.json.
"""

import json
import os
import time
import numpy as np
import pandas as pd

MANIFEST_PATH = "ml/data/expanded_daisee/expanded_manifest.csv"
OLD_EFF_PATH = "ml/experiments/candidate_b_frozen_effnet/data/daisee_effnet_b0_50x1280_fp16.npz"
OLD_SEQ_PATH = "scratch/candidate_c_temporal_gru/data/daisee_sequences_50x12.npz"
OUT_DIR = "ml/data/expanded_daisee"
CHUNK_DIR = os.path.join(OUT_DIR, "chunks")

EXPECTED_TOTAL = 8924
EXPECTED_PRESERVED = 3633
EXPECTED_NEW = 5291
NUM_CHUNKS = 27
SEQ_LEN = 50


def atomic_savez(path: str, **arrays) -> None:
    tmp_path = path + ".tmp.npz"
    np.savez(tmp_path, **arrays)
    os.replace(tmp_path, path)


def atomic_write_json(path: str, data: dict) -> None:
    tmp_path = path + ".tmp.json"
    with open(tmp_path, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2)
    os.replace(tmp_path, path)


def main() -> None:
    t0 = time.perf_counter()
    timings = {}

    # 1. Load manifest
    t_step = time.perf_counter()
    manifest = pd.read_csv(MANIFEST_PATH, dtype={"clip_base": str, "subject_id": str})
    N = len(manifest)
    if N != EXPECTED_TOTAL:
        raise ValueError(f"Expected {EXPECTED_TOTAL} rows in manifest, got {N}")
    if manifest["clip_base"].duplicated().any():
        dups = int(manifest["clip_base"].duplicated().sum())
        raise ValueError(f"Found {dups} duplicate clip_base IDs in manifest")

    new_df = manifest[~manifest["in_preserved_3633"]].reset_index(drop=True)
    preserved_df = manifest[manifest["in_preserved_3633"]].reset_index(drop=True)
    if len(preserved_df) != EXPECTED_PRESERVED or len(new_df) != EXPECTED_NEW:
        raise ValueError(
            f"Unexpected split sizes: preserved={len(preserved_df)}, new={len(new_df)}"
        )
    timings["load_manifest_sec"] = round(time.perf_counter() - t_step, 3)

    # 2. Load preserved 3,633-clip caches into memory ONCE
    t_step = time.perf_counter()
    with np.load(OLD_EFF_PATH, allow_pickle=True) as f_eff:
        old_eff_emb = f_eff["embeddings"]
        old_eff_masks = f_eff["masks"]
        old_eff_ids = f_eff["clip_ids"]

    with np.load(OLD_SEQ_PATH, allow_pickle=True) as f_seq:
        old_seq_feat = f_seq["features"]
        old_seq_masks = f_seq["masks"]
        old_seq_ids = f_seq["clip_ids"]

    old_eff_map = {
        str(c).replace(".avi", "").replace(".mp4", ""): i
        for i, c in enumerate(old_eff_ids)
    }
    old_seq_map = {
        str(c).replace(".avi", "").replace(".mp4", ""): i
        for i, c in enumerate(old_seq_ids)
    }
    timings["load_preserved_caches_sec"] = round(time.perf_counter() - t_step, 3)
    print(
        f"Loaded preserved caches into RAM in {timings['load_preserved_caches_sec']}s "
        f"(old_eff={old_eff_emb.shape}, old_seq={old_seq_feat.shape})",
        flush=True,
    )

    # 3. Load all 27 chunks and verify against new_df
    t_step = time.perf_counter()
    new_eff_all, new_kin_all, new_mask_all, new_csv_all = [], [], [], []
    for c_idx in range(NUM_CHUNKS):
        c_npz = os.path.join(CHUNK_DIR, f"chunk_{c_idx:04d}.npz")
        c_csv = os.path.join(CHUNK_DIR, f"chunk_{c_idx:04d}.csv")
        if not os.path.exists(c_npz) or not os.path.exists(c_csv):
            raise FileNotFoundError(f"Missing chunk {c_idx:04d}: {c_npz} / {c_csv}")
        with np.load(c_npz) as z:
            new_eff_all.append(z["embeddings"])
            new_kin_all.append(z["kinematics"])
            new_mask_all.append(z["masks"])
        new_csv_all.append(pd.read_csv(c_csv, dtype={"clip_base": str, "subject_id": str}))

    new_eff_cat = np.concatenate(new_eff_all, axis=0)
    new_kin_cat = np.concatenate(new_kin_all, axis=0)
    new_mask_cat = np.concatenate(new_mask_all, axis=0)
    new_meta_cat = pd.concat(new_csv_all, ignore_index=True)

    if len(new_meta_cat) != len(new_df):
        raise ValueError(
            f"Chunk CSV total rows ({len(new_meta_cat)}) != new_df rows ({len(new_df)})"
        )
    if new_meta_cat["clip_base"].duplicated().any():
        raise ValueError("Duplicate clip_base found in concatenated chunk CSVs")
    if not (new_meta_cat["clip_base"].to_numpy() == new_df["clip_base"].to_numpy()).all():
        raise ValueError("Chunk CSV clip_base order does not match new_df['clip_base']")

    new_idx_map = {cb: i for i, cb in enumerate(new_meta_cat["clip_base"])}
    timings["load_chunks_sec"] = round(time.perf_counter() - t_step, 3)
    print(
        f"Loaded and verified {NUM_CHUNKS} chunks in {timings['load_chunks_sec']}s "
        f"(new_eff={new_eff_cat.shape}, new_kin={new_kin_cat.shape})",
        flush=True,
    )

    # 4. Assemble full arrays in exact manifest order
    t_step = time.perf_counter()
    full_eff = np.zeros((N, SEQ_LEN, 1280), dtype=np.float16)
    full_kin = np.zeros((N, SEQ_LEN, 12), dtype=np.float32)
    full_mask = np.zeros((N, SEQ_LEN), dtype=bool)

    preserved_mask_diff_count = 0
    for i, (cb, is_pres) in enumerate(
        zip(manifest["clip_base"].tolist(), manifest["in_preserved_3633"].tolist())
    ):
        if is_pres:
            oi_e = old_eff_map[cb]
            oi_s = old_seq_map[cb]
            full_eff[i] = old_eff_emb[oi_e]
            full_kin[i] = old_seq_feat[oi_s]
            full_mask[i] = old_eff_masks[oi_e]
            if not np.array_equal(old_eff_masks[oi_e], old_seq_masks[oi_s]):
                preserved_mask_diff_count += 1
        else:
            ni = new_idx_map[cb]
            full_eff[i] = new_eff_cat[ni]
            full_kin[i] = new_kin_cat[ni]
            full_mask[i] = new_mask_cat[ni]

    timings["assemble_arrays_sec"] = round(time.perf_counter() - t_step, 3)
    print(f"Assembled full arrays in {timings['assemble_arrays_sec']}s", flush=True)

    # 5. Save outputs
    t_step = time.perf_counter()
    eff_out_path = os.path.join(OUT_DIR, "expanded_effnet_b0_50x1280_fp16.npz")
    seq_out_path = os.path.join(OUT_DIR, "expanded_sequences_50x12.npz")
    log_out_path = os.path.join(OUT_DIR, "new_clips_extraction_log.csv")
    summary_out_path = os.path.join(OUT_DIR, "feature_extraction_summary.json")
    report_out_path = os.path.join(OUT_DIR, "merge_integrity_report.json")

    clip_ids_arr = manifest["clip_base"].to_numpy()
    subject_ids_arr = manifest["subject_id"].to_numpy()

    atomic_savez(
        eff_out_path,
        embeddings=full_eff,
        masks=full_mask,
        clip_ids=clip_ids_arr,
        subject_ids=subject_ids_arr,
    )
    atomic_savez(
        seq_out_path,
        features=full_kin,
        masks=full_mask,
        clip_ids=clip_ids_arr,
        subject_ids=subject_ids_arr,
    )
    new_meta_cat.to_csv(log_out_path, index=False)

    summary = {
        "total_clips": N,
        "preserved_clips": int(manifest["in_preserved_3633"].sum()),
        "newly_extracted_clips": int((~manifest["in_preserved_3633"]).sum()),
        "new_clips_status_counts": {
            str(k): int(v) for k, v in new_meta_cat["status"].value_counts().items()
        },
        "mean_valid_frame_ratio": round(float(full_mask.mean()), 5),
        "nan_count_eff": int(np.isnan(full_eff).sum()),
        "nan_count_kin": int(np.isnan(full_kin).sum()),
        "elapsed_sec": round(time.perf_counter() - t0, 2),
    }
    atomic_write_json(summary_out_path, summary)
    timings["save_outputs_sec"] = round(time.perf_counter() - t_step, 3)
    print(f"Saved merged archives and logs in {timings['save_outputs_sec']}s", flush=True)

    # 6. Reload from disk and run thorough integrity verification
    t_step = time.perf_counter()
    with np.load(eff_out_path, allow_pickle=True) as z_eff:
        disk_eff = z_eff["embeddings"]
        disk_eff_mask = z_eff["masks"]
        disk_eff_ids = z_eff["clip_ids"]

    with np.load(seq_out_path, allow_pickle=True) as z_seq:
        disk_kin = z_seq["features"]
        disk_seq_mask = z_seq["masks"]
        disk_seq_ids = z_seq["clip_ids"]

    disk_log = pd.read_csv(log_out_path, dtype={"clip_base": str, "subject_id": str})

    eff_nan = int(np.isnan(disk_eff).sum())
    eff_inf = int(np.isinf(disk_eff).sum())
    kin_nan = int(np.isnan(disk_kin).sum())
    kin_inf = int(np.isinf(disk_kin).sum())

    is_pres_arr = manifest["in_preserved_3633"].to_numpy()
    valid_frames_per_clip = disk_eff_mask.sum(axis=1)
    pres_zero_valid = int((valid_frames_per_clip[is_pres_arr] == 0).sum())
    new_zero_valid = int((valid_frames_per_clip[~is_pres_arr] == 0).sum())

    non_success_df = disk_log[disk_log["status"] != "SUCCESS"]
    non_success_counts = {
        str(k): int(v) for k, v in non_success_df["status"].value_counts().items()
    }

    checks = {
        "exact_count_8924": (len(disk_eff) == EXPECTED_TOTAL and len(disk_kin) == EXPECTED_TOTAL),
        "zero_duplicate_clip_base_eff": int(pd.Series(disk_eff_ids).duplicated().sum()) == 0,
        "zero_duplicate_clip_base_seq": int(pd.Series(disk_seq_ids).duplicated().sum()) == 0,
        "exact_order_match_eff_manifest": bool((disk_eff_ids == clip_ids_arr).all()),
        "exact_order_match_seq_manifest": bool((disk_seq_ids == clip_ids_arr).all()),
        "chunk_csv_matches_new_df_order": bool(
            (disk_log["clip_base"].to_numpy() == new_df["clip_base"].to_numpy()).all()
        ),
        "eff_shape_and_dtype_ok": (
            disk_eff.shape == (EXPECTED_TOTAL, SEQ_LEN, 1280) and str(disk_eff.dtype) == "float16"
        ),
        "kin_shape_and_dtype_ok": (
            disk_kin.shape == (EXPECTED_TOTAL, SEQ_LEN, 12) and str(disk_kin.dtype) == "float32"
        ),
        "mask_shape_and_dtype_ok": (
            disk_eff_mask.shape == (EXPECTED_TOTAL, SEQ_LEN)
            and str(disk_eff_mask.dtype) == "bool"
            and disk_seq_mask.shape == (EXPECTED_TOTAL, SEQ_LEN)
            and str(disk_seq_mask.dtype) == "bool"
        ),
        "nan_inf_zero_eff": (eff_nan == 0 and eff_inf == 0),
        "nan_inf_zero_kin": (kin_nan == 0 and kin_inf == 0),
        "masks_identical_between_npz": bool(np.array_equal(disk_eff_mask, disk_seq_mask)),
    }
    all_passed = all(checks.values())
    timings["verify_disk_sec"] = round(time.perf_counter() - t_step, 3)
    timings["total_sec"] = round(time.perf_counter() - t0, 3)

    report = {
        "all_checks_passed": all_passed,
        "checks": checks,
        "shapes_and_dtypes": {
            "embeddings": {"shape": list(disk_eff.shape), "dtype": str(disk_eff.dtype)},
            "features": {"shape": list(disk_kin.shape), "dtype": str(disk_kin.dtype)},
            "masks_eff": {"shape": list(disk_eff_mask.shape), "dtype": str(disk_eff_mask.dtype)},
            "masks_seq": {"shape": list(disk_seq_mask.shape), "dtype": str(disk_seq_mask.dtype)},
        },
        "nan_inf_counts": {
            "embeddings_nan": eff_nan,
            "embeddings_inf": eff_inf,
            "features_nan": kin_nan,
            "features_inf": kin_inf,
        },
        "preserved_old_eff_vs_old_seq_mask_diffs": preserved_mask_diff_count,
        "zero_valid_frame_clips": {
            "preserved_3633": pres_zero_valid,
            "new_5291": new_zero_valid,
            "total_8924": pres_zero_valid + new_zero_valid,
        },
        "new_clips_status_counts": summary["new_clips_status_counts"],
        "new_clips_non_success_counts": non_success_counts,
        "new_clips_non_success_examples": non_success_df.head(20).to_dict(orient="records"),
        "mean_valid_frame_ratio": {
            "overall": round(float(disk_eff_mask.mean()), 5),
            "preserved_3633": round(float(disk_eff_mask[is_pres_arr].mean()), 5),
            "new_5291": round(float(disk_eff_mask[~is_pres_arr].mean()), 5),
        },
        "output_files_bytes": {
            "expanded_effnet_b0_50x1280_fp16.npz": os.path.getsize(eff_out_path),
            "expanded_sequences_50x12.npz": os.path.getsize(seq_out_path),
            "new_clips_extraction_log.csv": os.path.getsize(log_out_path),
            "feature_extraction_summary.json": os.path.getsize(summary_out_path),
        },
        "timings_sec": timings,
    }
    atomic_write_json(report_out_path, report)
    print("INTEGRITY REPORT:", json.dumps(report, indent=2), flush=True)

    if not all_passed:
        failed = [k for k, v in checks.items() if not v]
        raise RuntimeError(f"Integrity checks failed: {failed}")


if __name__ == "__main__":
    main()
