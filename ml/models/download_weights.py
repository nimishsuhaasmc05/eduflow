"""
Edu-Flow Pretrained Weight Downloader
======================================
Downloads AffectNet-pretrained HSEmotion/MobileNetV3 weights (~15MB)
for Affective Classification per Table II & Section IV-C of the Edu-Flow paper.
"""

import hashlib
import os
import sys
import urllib.request
import logging

logger = logging.getLogger("EduFlow.Downloader")
logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")

# Expected SHA-256 checksums for verified weights
EXPECTED_SHA256 = {
    "enet_b0_8_va_mtl": "b7b9522ec6062d94919ef5cf620b561bc0320c8d03c88a807b95accb0da3d600",
}

def _sha256_file(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()

def verify_checksum(file_path: str, model_name: str) -> None:
    expected = EXPECTED_SHA256.get(model_name)
    if not expected:
        return
    actual = _sha256_file(file_path)
    if actual.lower() != expected.lower():
        raise RuntimeError(
            f"SHA-256 verification failed for {file_path}: expected {expected}, got {actual}"
        )
    logger.info(f"SHA-256 verified for {model_name}: {actual}")

# Official HSE-Emotion / AffectNet weights
MODEL_URLS = {
    "enet_b0_8_va_mtl": [
        "https://raw.githubusercontent.com/sb-ai-lab/EmotiEffLib/main/models/affectnet_emotions/enet_b0_8_va_mtl.pt",
        "https://github.com/HSE-asavchenko/face-emotion-recognition/raw/main/models/affectnet_emotions/enet_b0_8_va_mtl.pt",
        "https://github.com/HSE-asavchenko/face-emotion-recognition/releases/download/v0.2/enet_b0_8_va_mtl.pt"
    ],
    "enet_b0_8_best_afew": [
        "https://raw.githubusercontent.com/sb-ai-lab/EmotiEffLib/main/models/affectnet_emotions/enet_b0_8_best_afew.pt",
        "https://github.com/HSE-asavchenko/face-emotion-recognition/raw/main/models/affectnet_emotions/enet_b0_8_best_afew.pt",
        "https://github.com/HSE-asavchenko/face-emotion-recognition/releases/download/v0.2/enet_b0_8_best_afew.pt"
    ],
}

DEFAULT_TARGET_DIR = os.path.join(os.path.dirname(__file__), "weights")

def download_model(model_name: str = "enet_b0_8_va_mtl", target_dir: str = DEFAULT_TARGET_DIR) -> str:
    """
    Downloads the selected pretrained model weights.
    """
    if model_name not in MODEL_URLS:
        raise ValueError(f"Unknown model name: {model_name}. Available: {list(MODEL_URLS.keys())}")

    os.makedirs(target_dir, exist_ok=True)
    filename = f"{model_name}.pt"
    file_path = os.path.join(target_dir, filename)

    if os.path.exists(file_path) and os.path.getsize(file_path) > 1000000:
        verify_checksum(file_path, model_name)
        logger.info(f"Model weights already present: {file_path} ({os.path.getsize(file_path) / (1024*1024):.2f} MB)")
        return file_path

    urls = MODEL_URLS[model_name]
    if isinstance(urls, str):
        urls = [urls]

    downloaded = False
    last_err = None

    for url in urls:
        try:
            logger.info(f"Downloading pretrained AffectNet weights ({model_name}) from: {url}")
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 EduFlow-ModelDownloader/1.0"})
            with urllib.request.urlopen(req) as response, open(file_path, "wb") as out_file:
                total_size = int(response.headers.get("Content-Length", 0))
                block_size = 1024 * 1024
                downloaded_size = 0
                while True:
                    buffer = response.read(block_size)
                    if not buffer:
                        break
                    downloaded_size += len(buffer)
                    out_file.write(buffer)
                    if total_size > 0:
                        percent = int(downloaded_size * 100 / total_size)
                        if downloaded_size % (5 * block_size) == 0 or percent == 100:
                            logger.info(f"Downloading {filename}: {percent}% ({downloaded_size / (1024*1024):.1f} MB / {total_size / (1024*1024):.1f} MB)")
            downloaded = True
            logger.info(f"Successfully downloaded weights to: {file_path} ({os.path.getsize(file_path) / (1024*1024):.2f} MB)")
            break
        except Exception as e:
            logger.warning(f"Failed download from {url}: {e}")
            last_err = e
            if os.path.exists(file_path):
                os.remove(file_path)

    if not downloaded:
        raise RuntimeError(f"Failed to download weights for {model_name} from all mirrors: {last_err}")

    verify_checksum(file_path, model_name)
    return file_path

if __name__ == "__main__":
    model = sys.argv[1] if len(sys.argv) > 1 and not sys.argv[1].startswith("-") else "enet_b0_8_va_mtl"
    download_model(model)
