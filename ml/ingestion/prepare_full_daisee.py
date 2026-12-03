"""
Resumable Full DAiSEE Ingestion, Integrity Validation & Subject-Disjoint Split Pipeline.

Expected official directory structure (after authorized download):
  ml/data/raw/daisee/DAiSEE/
    DataSet/{Train,Validation,Test}/<subject_id>/<clip_id>/<clip_id>.avi
    Labels/AllLabels.csv

Preserves:
  - ml/experiments/candidate_e_ordinal_uncertainty/verified_dataset_manifest.csv (3,633 clips)
  - Historical 7-subject held-out test split (subject_split_manifest.json)

Outputs to:
  ml/data/expanded_daisee/
"""

import argparse
import glob
import json
import os
import cv2
import numpy as np
import pandas as pd

TARGETS = ["Engagement", "Boredom", "Confusion", "Frustration"]
DEFAULT_RAW_DIR = "ml/data/raw/daisee/DAiSEE/DataSet"
DEFAULT_LABELS_CSV = "ml/data/raw/daisee/DAiSEE/Labels/AllLabels.csv"
PRESERVED_MANIFEST = "ml/experiments/candidate_e_ordinal_uncertainty/verified_dataset_manifest.csv"
PRESERVED_SPLITS = "ml/experiments/candidate_a_xgboost/subject_split_manifest.json"
OUT_DIR = "ml/data/expanded_daisee"


def load_checkpoint(ckpt_path: str) -> set[str]:
    done = set()
    if os.path.exists(ckpt_path):
        with open(ckpt_path, "r", encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if line:
                    done.add(json.loads(line)["clip_base"])
    return done


def verify_video_readable(path: str) -> bool:
    cap = cv2.VideoCapture(path)
    ok = cap.isOpened()
    if ok:
        ret, _ = cap.read()
        ok = bool(ret)
    cap.release()
    return ok


def main():
    parser = argparse.ArgumentParser(description="Prepare and validate expanded DAiSEE dataset")
    parser.add_argument("--raw-dir", default=DEFAULT_RAW_DIR)
    parser.add_argument("--labels-csv", default=DEFAULT_LABELS_CSV)
    parser.add_argument("--out-dir", default=OUT_DIR)
    parser.add_argument("--verify-videos", action="store_true", help="Probe each new video with OpenCV")
    parser.add_argument("--resume", action="store_true", help="Resume from extraction_checkpoint.jsonl")
    parser.add_argument("--dry-run", action="store_true", help="Run audit without writing expanded files")
    args = parser.parse_args()

    df_labels = pd.read_csv(args.labels_csv)
    df_labels.columns = df_labels.columns.str.strip()
    df_labels["clip_base"] = df_labels["ClipID"].astype(str).str.replace(r"\.(avi|mp4)$", "", regex=True)
    df_labels["subject_id"] = df_labels["clip_base"].str[:6].astype(int)

    vids = glob.glob(os.path.join(args.raw_dir, "**", "*.avi"), recursive=True) + glob.glob(
        os.path.join(args.raw_dir, "**", "*.mp4"), recursive=True
    )
    vid_map = {}
    dup_files = 0
    for v in vids:
        cb = os.path.splitext(os.path.basename(v))[0]
        if cb in vid_map:
            dup_files += 1
        else:
            vid_map[cb] = v.replace("\\", "/")

    preserved_df = pd.read_csv(PRESERVED_MANIFEST, dtype={"clip_base": str})
    preserved_clips = set(preserved_df["clip_base"])
    hist_splits = json.load(open(PRESERVED_SPLITS, encoding="utf-8"))
    hist_train = set(hist_splits["train_subjects"])
    hist_val = set(hist_splits["val_subjects"])
    hist_test = set(hist_splits["test_subjects"])

    ckpt_path = os.path.join(args.out_dir, "extraction_checkpoint.jsonl")
    already_checked = load_checkpoint(ckpt_path) if args.resume else set()

    unreadable = []
    missing_videos = 0
    rows = []
    for _, row in df_labels.iterrows():
        cb = row["clip_base"]
        if cb not in vid_map:
            missing_videos += 1
            continue
        for t in TARGETS:
            v = int(row[t])
            if v < 0 or v > 3:
                raise ValueError(f"Invalid label {t}={v} for {cb}")

        vpath = vid_map[cb]
        if args.verify_videos and cb not in preserved_clips and cb not in already_checked:
            if not verify_video_readable(vpath):
                unreadable.append(cb)
                continue
            if not args.dry_run:
                os.makedirs(args.out_dir, exist_ok=True)
                with open(ckpt_path, "a", encoding="utf-8") as cf:
                    cf.write(json.dumps({"clip_base": cb, "readable": True}) + "\n")

        rows.append(
            {
                "clip_base": cb,
                "subject_id": int(row["subject_id"]),
                "video_path": vpath,
                "Engagement": int(row["Engagement"]),
                "Boredom": int(row["Boredom"]),
                "Confusion": int(row["Confusion"]),
                "Frustration": int(row["Frustration"]),
                "in_preserved_3633": cb in preserved_clips,
            }
        )

    exp_df = pd.DataFrame(rows)
    all_subjs = sorted(exp_df["subject_id"].unique().tolist())
    new_subjs = [s for s in all_subjs if s not in (hist_train | hist_val | hist_test)]

    rng = np.random.RandomState(42)
    rng.shuffle(new_subjs)
    n_new = len(new_subjs)
    n_new_val = int(round(0.15 * n_new))
    n_new_test = int(round(0.15 * n_new))
    new_train = set(new_subjs[: n_new - n_new_val - n_new_test])
    new_val = set(new_subjs[n_new - n_new_val - n_new_test : n_new - n_new_test])
    new_test = set(new_subjs[n_new - n_new_test :])

    train_subjs = sorted(hist_train | new_train)
    val_subjs = sorted(hist_val | new_val)
    test_subjs = sorted(hist_test | new_test)
    assert len(set(train_subjs) & set(val_subjs)) == 0
    assert len(set(train_subjs) & set(test_subjs)) == 0
    assert len(set(val_subjs) & set(test_subjs)) == 0

    def assign_part(sid: int) -> str:
        if sid in hist_test:
            return "historical_test"
        if sid in new_test:
            return "expanded_test"
        if sid in val_subjs:
            return "val"
        return "train"

    exp_df["partition"] = exp_df["subject_id"].map(assign_part)

    audit = {
        "labels_total_rows": int(len(df_labels)),
        "videos_found_on_disk": int(len(vid_map)),
        "duplicate_video_filenames": dup_files,
        "missing_videos_vs_alllabels": missing_videos,
        "unreadable_videos": len(unreadable),
        "verified_merged_clips": int(len(exp_df)),
        "unique_subjects": len(all_subjs),
        "new_subjects_added": len(new_subjs),
        "partitions": exp_df["partition"].value_counts().to_dict(),
        "historical_test_subjects_preserved": len(hist_test),
    }

    if not args.dry_run:
        os.makedirs(args.out_dir, exist_ok=True)
        exp_df.to_csv(os.path.join(args.out_dir, "expanded_manifest.csv"), index=False)
        with open(os.path.join(args.out_dir, "expanded_split_manifest.json"), "w", encoding="utf-8") as f:
            json.dump({"train_subjects": train_subjs, "val_subjects": val_subjs, "historical_test_subjects": sorted(hist_test), "expanded_test_subjects": sorted(new_test)}, f, indent=2)
        with open(os.path.join(args.out_dir, "ingestion_audit.json"), "w", encoding="utf-8") as f:
            json.dump(audit, f, indent=2)

    print(json.dumps(audit, indent=2))


if __name__ == "__main__":
    main()
