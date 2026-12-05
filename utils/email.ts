import path from 'node:path';
import nodemailer from 'nodemailer';
import pug from 'pug';
import { convert } from 'html-to-text';

interface Recipient {
  email: string;
  name: string;
}

const VIEWS = path.join(import.meta.dirname, '..', 'views', 'email');

export default class Email {
  to: string;
  firstName: string;
  url: string;
  from: string;

  constructor(user: Recipient, url: string) {
    this.to = user.email;
    this.firstName = user.name.split(' ')[0] ?? user.name;
    this.url = url;
    this.from = `Chris Vasdaris <${process.env.EMAIL_FROM}>`;
  }

  newTransport() {
    const { env } = process;
    if (env.NODE_ENV === 'production') {
      // Send email with Brevo
      return nodemailer.createTransport({
        host: env.BREVO_HOST,
        port: Number(env.BREVO_PORT),
        auth: { user: env.BREVO_LOGIN, pass: env.BREVO_PASSWORD },
      });
    }
    return nodemailer.createTransport({
      host: env.EMAIL_HOST,
      port: Number(env.EMAIL_PORT),
      auth: { user: env.EMAIL_USERNAME, pass: env.EMAIL_PASSWORD },
    });
  }

  async send(template: string, subject: string) {
    // 1) Render HTML based on a pug template
    const html = pug.renderFile(path.join(VIEWS, `${template}.pug`), {
      firstName: this.firstName,
      url: this.url,
      subject,
    });
    // 2) Define the email options and send it
    await this.newTransport().sendMail({
      from: this.from,
      to: this.to,
      subject,
      html,
      text: convert(html, { wordwrap: false }),
    });
  }

  async sendWelcome() {
    await this.send('welcome', 'Welcome to the Natours Family!');
  }

  async sendPasswordReset() {
    await this.send(
      'passwordReset',
      'Your password reset token (valid for 10 minutes)',
    );
  }
}
