import os
import json
import smtplib
import logging
from datetime import datetime, timezone
from email.mime.text import MIMEText
from email.mime.multipart import MIMEMultipart
from typing import Dict, Any, List, Optional
from app.core.config import settings

logger = logging.getLogger(__name__)

class EmailService:
    # In-memory test outbox for test assertion and validation
    test_outbox: List[Dict[str, Any]] = []

    @classmethod
    def get_verification_url(cls, token: str) -> str:
        base_url = settings.FRONTEND_URL.rstrip("/")
        return f"{base_url}/verify-email?token={token}"

    @classmethod
    def build_verification_html(cls, full_name: str, verification_url: str, expire_hours: int = 24) -> str:
        safe_name = full_name or "Learner"
        return f"""<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>Verify your EduFlow Account</title>
  <style>
    body {{ font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #07090E; color: #F1F5F9; margin: 0; padding: 24px; }}
    .container {{ max-width: 540px; margin: 0 auto; background: #0E131E; border: 1px solid #1E293B; border-radius: 16px; overflow: hidden; box-shadow: 0 20px 40px rgba(0,0,0,0.6); }}
    .header {{ padding: 28px 32px; background: linear-gradient(135deg, #0C1220 0%, #070A10 100%); border-bottom: 1px solid #1E293B; text-align: center; }}
    .brand {{ font-size: 24px; font-weight: 900; color: #FFFFFF; letter-spacing: -0.5px; }}
    .brand-flow {{ color: #38BDF8; }}
    .content {{ padding: 32px; }}
    h1 {{ font-size: 20px; font-weight: 800; color: #FFFFFF; margin-top: 0; margin-bottom: 16px; }}
    p {{ font-size: 14px; line-height: 1.6; color: #94A3B8; margin-bottom: 20px; }}
    .button-container {{ text-align: center; margin: 32px 0; }}
    .btn {{ display: inline-block; padding: 14px 32px; background: linear-gradient(90deg, #0EA5E9, #0284C7); color: #FFFFFF !important; text-decoration: none; font-weight: 700; font-size: 14px; border-radius: 10px; box-shadow: 0 4px 14px rgba(14,165,233,0.4); }}
    .token-box {{ background: #090D15; border: 1px dashed #38BDF8; border-radius: 8px; padding: 12px; margin: 20px 0; word-break: break-all; font-family: monospace; font-size: 12px; color: #38BDF8; text-align: center; }}
    .footer {{ padding: 20px 32px; background: #080B10; border-top: 1px solid #1E293B; text-align: center; font-size: 11px; color: #64748B; }}
    .notice {{ font-size: 12px; color: #64748B; line-height: 1.5; }}
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <div class="brand">Edu<span class="brand-flow">Flow</span></div>
      <div style="font-size: 10px; font-family: monospace; color: #38BDF8; letter-spacing: 2px; margin-top: 4px;">CLOSED-LOOP ADAPTIVE LEARNING</div>
    </div>
    <div class="content">
      <h1>Verify your email address</h1>
      <p>Hello <strong>{safe_name}</strong>,</p>
      <p>Welcome to EduFlow. To activate your account and start your adaptive learning journey with the AI Socratic Tutor and real-time focus feedback, please verify your email address.</p>
      
      <div class="button-container">
        <a href="{verification_url}" class="btn" target="_blank">Verify Email Address</a>
      </div>

      <p class="notice">If the button above does not work, copy and paste this single-use link into your browser:</p>
      <div class="token-box">{verification_url}</div>

      <p class="notice">
        • This link is single-use and will expire in <strong>{expire_hours} hours</strong>.<br>
        • If you did not create an account on EduFlow, you can safely ignore this email.
      </p>
    </div>
    <div class="footer">
      © {datetime.now(timezone.utc).year} EduFlow Adaptive Education. All rights reserved.<br>
      Privacy-first affective computing with zero server video uploads.
    </div>
  </div>
</body>
</html>"""

    @classmethod
    def build_verification_text(cls, full_name: str, verification_url: str, expire_hours: int = 24) -> str:
        safe_name = full_name or "Learner"
        return f"""Verify your EduFlow Account

Hello {safe_name},

Welcome to EduFlow! Please click the single-use link below to verify your email address and activate your account:

{verification_url}

This link will expire in {expire_hours} hours.
If you did not create an account on EduFlow, you can safely ignore this email.

--
EduFlow Adaptive Learning System
"""

    @classmethod
    def send_verification_email(cls, email: str, full_name: str, token: str) -> Dict[str, Any]:
        """
        Sends verification email.
        If SMTP credentials are configured, sends via SMTP.
        Otherwise (dev/test mode), safely saves to dev outbox directory and in-memory test queue.
        """
        verification_url = cls.get_verification_url(token)
        html_content = cls.build_verification_html(full_name, verification_url, settings.EMAIL_VERIFICATION_TOKEN_EXPIRE_HOURS)
        text_content = cls.build_verification_text(full_name, verification_url, settings.EMAIL_VERIFICATION_TOKEN_EXPIRE_HOURS)

        record = {
            "to_email": email,
            "full_name": full_name,
            "token": token,
            "verification_url": verification_url,
            "sent_at": datetime.now(timezone.utc).isoformat(),
            "delivered": False,
            "method": "dev_outbox"
        }

        # Try live SMTP if configured
        if settings.SMTP_HOST and settings.SMTP_USER and settings.SMTP_PASSWORD:
            try:
                msg = MIMEMultipart("alternative")
                msg["Subject"] = "Verify your EduFlow account"
                msg["From"] = f"{settings.EMAILS_FROM_NAME} <{settings.EMAILS_FROM_EMAIL}>"
                msg["To"] = email

                part1 = MIMEText(text_content, "plain")
                part2 = MIMEText(html_content, "html")
                msg.attach(part1)
                msg.attach(part2)

                server = smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT, timeout=10)
                if settings.SMTP_TLS:
                    server.starttls()
                server.login(settings.SMTP_USER, settings.SMTP_PASSWORD)
                server.sendmail(settings.EMAILS_FROM_EMAIL, [email], msg.as_string())
                server.quit()

                record["delivered"] = True
                record["method"] = "smtp"
                logger.info("Verification email sent via SMTP to %s", email)
                return record
            except Exception as e:
                logger.error("Failed to send verification email via SMTP: %s", e)
                record["error"] = str(e)
                # Fall back to dev outbox recording
                cls._save_to_outbox(record, html_content)
                cls.test_outbox.append(record)
                return record

        # Local dev/test fallback
        cls._save_to_outbox(record, html_content)
        record["delivered"] = True
        cls.test_outbox.append(record)
        return record

    @classmethod
    def _is_within_media_dir(cls, target_dir: str) -> bool:
        try:
            target = os.path.realpath(os.path.abspath(target_dir))
            media = os.path.realpath(os.path.abspath(settings.MEDIA_DIR))
            return os.path.commonpath([target, media]) == media
        except ValueError:
            return False

    @classmethod
    def _save_to_outbox(cls, record: Dict[str, Any], html_content: str, prefix: str = "verify") -> Optional[str]:
        try:
            outbox_dir = settings.EMAIL_DEV_OUTBOX_DIR
            if not outbox_dir or cls._is_within_media_dir(outbox_dir):
                logger.warning(
                    "Refusing to write dev outbox email inside public media directory (%s).",
                    outbox_dir,
                )
                return None
            os.makedirs(outbox_dir, exist_ok=True)
            timestamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
            safe_email = record["to_email"].replace("@", "_at_").replace(".", "_")
            filepath = os.path.join(outbox_dir, f"{prefix}_{safe_email}_{timestamp}.json")
            with open(filepath, "w", encoding="utf-8") as f:
                json.dump(record, f, indent=2)
            return filepath
        except Exception as e:
            logger.warning("Could not persist test email to disk: %s", e)
            return None

    @classmethod
    def get_password_reset_url(cls, token: str) -> str:
        base_url = settings.FRONTEND_URL.rstrip("/")
        return f"{base_url}/reset-password?token={token}"

    @classmethod
    def build_password_reset_html(cls, full_name: str, reset_url: str, expire_minutes: int = 30) -> str:
        safe_name = full_name or "Learner"
        return f"""<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><title>Reset your EduFlow Password</title></head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background:#07090E; color:#F1F5F9; padding:24px;">
  <div style="max-width:540px; margin:0 auto; background:#0E131E; border:1px solid #1E293B; border-radius:16px; padding:32px;">
    <h1 style="margin-top:0; color:#FFFFFF;">Reset your password</h1>
    <p style="color:#94A3B8;">Hello <strong>{safe_name}</strong>,</p>
    <p style="color:#94A3B8;">We received a request to reset your EduFlow password. Click the button below to choose a new password:</p>
    <p style="text-align:center; margin:28px 0;">
      <a href="{reset_url}" style="display:inline-block; padding:12px 28px; background:#0EA5E9; color:#FFFFFF; text-decoration:none; font-weight:700; border-radius:10px;">Reset Password</a>
    </p>
    <p style="font-size:12px; color:#64748B; word-break:break-all;">Or copy this single-use link: {reset_url}</p>
    <p style="font-size:12px; color:#64748B;">This link is single-use and expires in <strong>{expire_minutes} minutes</strong>. If you did not request a password reset, you can safely ignore this email.</p>
  </div>
</body>
</html>"""

    @classmethod
    def build_password_reset_text(cls, full_name: str, reset_url: str, expire_minutes: int = 30) -> str:
        safe_name = full_name or "Learner"
        return f"""Reset your EduFlow Password

Hello {safe_name},

We received a request to reset your EduFlow password. Use the single-use link below within {expire_minutes} minutes:

{reset_url}

If you did not request a password reset, you can safely ignore this email.

--
EduFlow Adaptive Learning System
"""

    @classmethod
    def send_password_reset_email(cls, email: str, full_name: str, token: str) -> Dict[str, Any]:
        """
        Sends password reset email.
        If SMTP credentials are configured, sends via SMTP.
        Otherwise uses the local-development outbox/log workflow (marked as local_dev_outbox, delivered=False).
        """
        reset_url = cls.get_password_reset_url(token)
        expire_minutes = settings.PASSWORD_RESET_TOKEN_EXPIRE_MINUTES
        html_content = cls.build_password_reset_html(full_name, reset_url, expire_minutes)
        text_content = cls.build_password_reset_text(full_name, reset_url, expire_minutes)

        record = {
            "type": "password_reset",
            "to_email": email,
            "full_name": full_name,
            "token": token,
            "reset_url": reset_url,
            "sent_at": datetime.now(timezone.utc).isoformat(),
            "delivered": False,
            "method": "local_dev_outbox",
        }

        if settings.SMTP_HOST and settings.SMTP_USER and settings.SMTP_PASSWORD:
            try:
                msg = MIMEMultipart("alternative")
                msg["Subject"] = "Reset your EduFlow password"
                msg["From"] = f"{settings.EMAILS_FROM_NAME} <{settings.EMAILS_FROM_EMAIL}>"
                msg["To"] = email

                msg.attach(MIMEText(text_content, "plain"))
                msg.attach(MIMEText(html_content, "html"))

                server = smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT, timeout=10)
                if settings.SMTP_TLS:
                    server.starttls()
                server.login(settings.SMTP_USER, settings.SMTP_PASSWORD)
                server.sendmail(settings.EMAILS_FROM_EMAIL, [email], msg.as_string())
                server.quit()

                record["delivered"] = True
                record["method"] = "smtp"
                logger.info("Password reset email sent via SMTP to %s", email)
                cls.test_outbox.append(record)
                return record
            except Exception as e:
                logger.error("Failed to send password reset email via SMTP: %s", e)
                record["error"] = str(e)

        logger.info(
            "[LOCAL DEV OUTBOX] SMTP unavailable; password reset email for %s written to local dev outbox (not delivered externally).",
            email,
        )
        cls._save_to_outbox(record, html_content, prefix="reset")
        cls.test_outbox.append(record)
        return record

    @classmethod
    def get_test_outbox(cls) -> List[Dict[str, Any]]:
        return cls.test_outbox

    @classmethod
    def clear_test_outbox(cls):
        cls.test_outbox.clear()


email_service = EmailService()

