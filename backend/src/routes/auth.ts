import { Router } from "express";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { publicUserSelect, toPublicUser } from "../lib/publicUser";
import { authCookieOptions, requireAuth, signToken } from "../lib/auth";
import { asyncHandler } from "../lib/asyncHandler";
import { resetOtpEmailHtml, sendEmail, verifyEmailHtml } from "../lib/email";
import { getFrontendOrigin } from "../lib/corsOrigins";
import { rateLimit } from "../lib/rateLimit";

const router = Router();

const loginLimiter = rateLimit({ name: "auth-login", windowMs: 15 * 60_000, max: 30 });
const registerLimiter = rateLimit({ name: "auth-register", windowMs: 15 * 60_000, max: 10 });
const resendLimiter = rateLimit({ name: "auth-resend", windowMs: 15 * 60_000, max: 5 });
const forgotLimiter = rateLimit({ name: "auth-forgot", windowMs: 15 * 60_000, max: 5 });
const resetLimiter = rateLimit({ name: "auth-reset", windowMs: 15 * 60_000, max: 10 });

function isProduction() {
  return process.env.NODE_ENV === "production";
}

function generateOtp() {
  return String(crypto.randomInt(100000, 1000000));
}

function generateVerifyToken() {
  return crypto.randomBytes(32).toString("hex");
}

function frontendUrl() {
  return getFrontendOrigin();
}

function buildVerifyUrl(token: string) {
  return `${frontendUrl()}/auth/verify?token=${encodeURIComponent(token)}`;
}

const registerSchema = z.object({
  name: z.string().min(2),
  email: z.string().email(),
  password: z
    .string()
    .min(8)
    .regex(/[A-Z]/, "Must include uppercase")
    .regex(/[0-9]/, "Must include a number"),
  role: z.enum(["buyer", "seller"]).default("buyer"),
});

router.post(
  "/register",
  registerLimiter,
  asyncHandler(async (req, res) => {
    const data = registerSchema.parse(req.body);
    const existing = await prisma.user.findUnique({
      where: { email: data.email.toLowerCase() },
    });
    if (existing) {
      return res.status(400).json({ error: "Email already registered" });
    }

    const verifyToken = generateVerifyToken();
    const passwordHash = await bcrypt.hash(data.password, 12);
    const user = await prisma.user.create({
      data: {
        name: data.name,
        email: data.email.toLowerCase(),
        passwordHash,
        role: data.role,
        otpCode: verifyToken,
        otpExpiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      },
    });

    const verifyUrl = buildVerifyUrl(verifyToken);
    const sent = await sendEmail(
      user.email,
      "Verify your Bid On account",
      verifyEmailHtml(verifyUrl)
    );

    // Local/demo convenience only: when mail is not delivered outside
    // production, surface the link so registration is not blocked.
    // In production the verification link must only ever go by email —
    // returning it would let anyone verify an address they do not own.
    const exposeDevLink = !sent.delivered && !isProduction();
    res.status(201).json({
      message: sent.delivered
        ? "Registered. Check your email for a verification link."
        : exposeDevLink
          ? "Registered. Email could not be sent — use the verification link shown on the next screen."
          : "Registered, but the verification email could not be sent. Please try resending later or contact support.",
      email: user.email,
      emailDelivered: sent.delivered,
      ...(exposeDevLink
        ? {
            verifyUrl,
            ...(sent.previewUrl ? { emailPreviewUrl: sent.previewUrl } : {}),
          }
        : {}),
    });
  })
);

router.post(
  "/verify",
  asyncHandler(async (req, res) => {
    const schema = z.object({
      token: z.string().min(32),
    });
    const { token } = schema.parse(req.body);
    const user = await prisma.user.findFirst({
      where: { otpCode: token },
    });
    if (!user) {
      return res.status(400).json({ error: "Invalid or expired verification link" });
    }
    if (user.verified) {
      return res.status(400).json({ error: "Email already verified" });
    }
    if (user.otpExpiresAt && user.otpExpiresAt < new Date()) {
      return res.status(400).json({ error: "Verification link expired" });
    }

    const updated = await prisma.user.update({
      where: { id: user.id },
      data: { verified: true, otpCode: null, otpExpiresAt: null },
    });

    const jwt = signToken({
      id: updated.id,
      email: updated.email,
      role: updated.role,
      name: updated.name,
    });

    res.cookie("token", jwt, authCookieOptions());

    res.json({
      token: jwt,
      user: toPublicUser(updated),
    });
  })
);

router.post(
  "/resend-otp",
  resendLimiter,
  asyncHandler(async (req, res) => {
    const email = z.string().email().parse(req.body.email);
    const user = await prisma.user.findUnique({
      where: { email: email.toLowerCase() },
    });
    if (!user) return res.status(404).json({ error: "User not found" });
    if (user.verified) return res.json({ message: "Already verified" });

    const verifyToken = generateVerifyToken();
    await prisma.user.update({
      where: { id: user.id },
      data: {
        otpCode: verifyToken,
        otpExpiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      },
    });
    const verifyUrl = buildVerifyUrl(verifyToken);
    const sent = await sendEmail(
      user.email,
      "Verify your Bid On account",
      verifyEmailHtml(verifyUrl)
    );
    // See register: never return the verification link in production.
    const exposeDevLink = !sent.delivered && !isProduction();
    res.json({
      message: sent.delivered
        ? "Verification email resent"
        : exposeDevLink
          ? "Email could not be sent — use the verification link below."
          : "Verification email could not be sent. Please try again later or contact support.",
      emailDelivered: sent.delivered,
      ...(exposeDevLink
        ? {
            verifyUrl,
            ...(sent.previewUrl ? { emailPreviewUrl: sent.previewUrl } : {}),
          }
        : {}),
    });
  })
);

router.post(
  "/login",
  loginLimiter,
  asyncHandler(async (req, res) => {
    const schema = z.object({
      email: z.string().email(),
      password: z.string().min(1),
    });
    const { email, password } = schema.parse(req.body);
    const user = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });
    if (!user) return res.status(401).json({ error: "Invalid credentials" });
    if (user.suspended) return res.status(403).json({ error: "Account suspended" });

    const ok = await bcrypt.compare(password, user.passwordHash);
    if (!ok) return res.status(401).json({ error: "Invalid credentials" });
    if (!user.verified) {
      return res.status(403).json({
        error: "Email not verified",
        needsVerification: true,
        email: user.email,
      });
    }

    const token = signToken({
      id: user.id,
      email: user.email,
      role: user.role,
      name: user.name,
    });

    res.cookie("token", token, authCookieOptions());

    res.json({
      token,
      user: toPublicUser(user),
    });
  })
);

router.post("/logout", (_req, res) => {
  const { maxAge: _maxAge, ...clearOpts } = authCookieOptions();
  res.clearCookie("token", clearOpts);
  res.json({ message: "Logged out" });
});

const passwordRules = z
  .string()
  .min(8)
  .regex(/[A-Z]/, "Must include uppercase")
  .regex(/[0-9]/, "Must include a number");

router.post(
  "/forgot-password",
  forgotLimiter,
  asyncHandler(async (req, res) => {
    const email = z.string().email().parse(req.body.email).toLowerCase();
    const user = await prisma.user.findUnique({ where: { email } });

    let emailDelivered: boolean | undefined;
    let devOtp: string | undefined;
    if (user) {
      const otp = generateOtp();
      await prisma.user.update({
        where: { id: user.id },
        data: {
          resetOtpCode: otp,
          resetOtpExpiresAt: new Date(Date.now() + 10 * 60 * 1000),
        },
      });
      const sent = await sendEmail(
        user.email,
        "Reset your Bid On password",
        resetOtpEmailHtml(otp)
      );
      emailDelivered = sent.delivered;
      // Local/demo convenience only. In production the OTP must only ever
      // go by email — returning it would allow unauthenticated account
      // takeover of any account whose email is known.
      if (!sent.delivered && !isProduction()) {
        devOtp = otp;
      }
    }

    res.json({
      message: devOtp
        ? "Email could not be sent — use the reset code shown on screen."
        : "If an account exists for that email, a reset code has been sent.",
      email,
      // Omit in production: its presence would reveal whether the account exists.
      ...(emailDelivered !== undefined && !isProduction()
        ? { emailDelivered }
        : {}),
      ...(devOtp ? { devOtp } : {}),
    });
  })
);

router.post(
  "/reset-password",
  resetLimiter,
  asyncHandler(async (req, res) => {
    const schema = z.object({
      email: z.string().email(),
      otp: z.string().length(6),
      password: passwordRules,
    });
    const { email, otp, password } = schema.parse(req.body);
    const user = await prisma.user.findUnique({
      where: { email: email.toLowerCase() },
    });
    if (!user || !user.resetOtpCode || user.resetOtpCode !== otp) {
      return res.status(400).json({ error: "Invalid or expired reset code" });
    }
    if (user.resetOtpExpiresAt && user.resetOtpExpiresAt < new Date()) {
      return res.status(400).json({ error: "Reset code expired" });
    }

    const passwordHash = await bcrypt.hash(password, 12);
    await prisma.user.update({
      where: { id: user.id },
      data: {
        passwordHash,
        resetOtpCode: null,
        resetOtpExpiresAt: null,
      },
    });

    res.json({ message: "Password updated. You can log in now." });
  })
);

router.get(
  "/me",
  requireAuth,
  asyncHandler(async (req, res) => {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.id },
      select: publicUserSelect,
    });
    if (!user) return res.status(404).json({ error: "User not found" });
    res.json({ user: toPublicUser(user) });
  })
);

export default router;
