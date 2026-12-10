import nodemailer from 'nodemailer';
import twilio from 'twilio';
import { config } from '../config/env.js';

let ioInstance = null;

export function setSocketIo(io) {
  ioInstance = io;
}

export function getSocketIo() {
  return ioInstance;
}

function getTwilioClient() {
  const { accountSid, authToken } = config.twilio;
  if (!accountSid || !authToken) return null;
  return twilio(accountSid, authToken);
}

function getMailTransporter() {
  const { host, port, secure, user, pass } = config.smtp;
  if (!host || !user || !pass) return null;
  return nodemailer.createTransport({
    host,
    port,
    secure,
    auth: { user, pass },
  });
}

/**
 * Notifies a single matched donor via Socket.io (primary) and optional
 * Twilio SMS / Nodemailer Email fallback channels.
 */
export async function notifyMatchedDonor({ donorUser, hospital, request, match }) {
  const channels = [];

  if (ioInstance) {
    ioInstance.to(`user:${String(donorUser._id)}`).emit('request:new_alert', {
      requestId: String(request._id),
      matchId: String(match._id),
      bloodGroup: request.bloodGroup,
      units: request.units,
      urgency: request.urgency,
      hospitalName: hospital.hospitalName,
      hospitalAddress: hospital.address,
      distanceKm: match.distanceKm,
      etaMinutes: match.etaMinutes,
      compatibilityType: match.compatibilityType,
      tier: match.tier,
      createdAt: request.createdAt,
    });
    channels.push('socket');
  }

  const alertMessage = `BloodLink Emergency: ${request.units} unit(s) of ${request.bloodGroup} needed at ${hospital.hospitalName} (${match.distanceKm} km away, urgency: ${request.urgency}). Open the BloodLink app to accept or decline.`;

  const twilioClient = getTwilioClient();
  if (twilioClient && config.twilio.fromNumber && donorUser.phone) {
    try {
      await twilioClient.messages.create({
        body: alertMessage,
        from: config.twilio.fromNumber,
        to: donorUser.phone,
      });
      channels.push('twilio_sms');
    } catch (err) {
      console.warn('[Notification] Twilio sandbox fallback failed:', err.message);
      channels.push('sms_sandbox_log');
    }
  } else {
    channels.push('sms_sandbox_log');
  }

  const mailer = getMailTransporter();
  if (mailer && donorUser.email) {
    try {
      await mailer.sendMail({
        from: config.smtp.from,
        to: donorUser.email,
        subject: `[BloodLink ${request.urgency.toUpperCase()}] ${request.bloodGroup} Blood Needed`,
        text: alertMessage,
      });
      channels.push('nodemailer_email');
    } catch (err) {
      console.warn('[Notification] Nodemailer fallback failed:', err.message);
      channels.push('email_sandbox_log');
    }
  } else {
    channels.push('email_sandbox_log');
  }

  return channels;
}

export function emitHospitalUpdate(hospitalId, eventName, payload) {
  if (!ioInstance) return;
  ioInstance.to(`hospital:${String(hospitalId)}`).emit(eventName, payload);
}

export function emitDonorUpdate(donorUserId, eventName, payload) {
  if (!ioInstance) return;
  ioInstance.to(`user:${String(donorUserId)}`).emit(eventName, payload);
}

export function emitToAllHospitals(eventName, payload) {
  if (!ioInstance) return;
  ioInstance.to('hospitals').emit(eventName, payload);
}

/**
 * Sends a 6-digit password reset code via Nodemailer SMTP when configured,
 * or logs a sandbox/demo message cleanly when SMTP is unconfigured.
 */
export async function sendPasswordResetEmail({ email, name, code }) {
  const mailer = getMailTransporter();
  if (mailer) {
    try {
      await mailer.sendMail({
        from: config.smtp.from,
        to: email,
        subject: '[BloodLink] Password Reset Verification Code',
        text: `Hello ${name},\n\nYour BloodLink password reset code is: ${code}\nIt expires in 15 minutes.\n`,
      });
      return { channel: 'nodemailer_email', smtpConfigured: true };
    } catch (err) {
      console.warn('[Notification] Password reset SMTP failed:', err.message);
    }
  }

  console.log(`[PasswordReset Sandbox] Email=${email} Code=${code}`);
  return { channel: 'sandbox_log', smtpConfigured: false };
}
