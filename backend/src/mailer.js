import nodemailer from 'nodemailer';

// Real mail through SMTP (Gmail app password). Without SMTP settings (dev only) mails are printed.
export function createMailer(cfg) {
  const { host, port, user, pass, from } = cfg.smtp;
  if (!user || !pass) {
    return {
      async send({ to, subject, text }) {
        console.log(`[mail:dev] to=${to} subject="${subject}"\n${text}`);
      },
    };
  }
  const tx = nodemailer.createTransport({ host, port, secure: port === 465, auth: { user, pass } });
  return {
    async send({ to, subject, text }) {
      await tx.sendMail({ from: `Autorado <${from}>`, to, subject, text });
    },
  };
}
