/**
 * Runtime alert notification senders (Slack, Email, SMS).
 */

import { colors } from './shared.js';

async function sendSlackAlert(
  webhookUrl: string,
  ferniMessage: string,
  analysis: { severity: string; issue: string },
  isContainer: boolean
): Promise<void> {
  const emoji =
    analysis.severity === 'critical' ? '🚨' : analysis.severity === 'warning' ? '⚠️' : '✅';
  const color =
    analysis.severity === 'critical'
      ? '#dc3545'
      : analysis.severity === 'warning'
        ? '#ffc107'
        : '#28a745';

  const payload = {
    username: 'Ferni',
    icon_emoji: ':herb:',
    attachments: [
      {
        color,
        blocks: [
          {
            type: 'section',
            text: {
              type: 'mrkdwn',
              text: `${emoji} *Runtime Alert*\n\n🌿 ${ferniMessage}`,
            },
          },
          {
            type: 'context',
            elements: [
              {
                type: 'mrkdwn',
                text: `*Environment:* ${isContainer ? 'Container' : 'Local'} | *Time:* ${new Date().toLocaleString()}`,
              },
            ],
          },
        ],
      },
    ],
  };

  try {
    await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch (error) {
    console.log(
      `  ${colors.dim}(Slack notification failed: ${(error as Error).message})${colors.reset}`
    );
  }
}

async function sendEmailAlert(
  ferniMessage: string,
  analysis: { severity: string; issue: string },
  isContainer: boolean
): Promise<void> {
  const mailgunKey = process.env.MAILGUN_API_KEY;
  const mailgunDomain = process.env.MAILGUN_DOMAIN;
  const toEmail = process.env.FERNI_ALERT_EMAIL || process.env.ALERT_EMAIL;
  const fromEmail = process.env.FERNI_FROM_EMAIL || 'ferni@voiceai.app';

  if (!toEmail) {
    console.log(`  ${colors.dim}(Email skipped: FERNI_ALERT_EMAIL not configured)${colors.reset}`);
    return;
  }

  const emoji =
    analysis.severity === 'critical' ? '🚨' : analysis.severity === 'warning' ? '⚠️' : '✅';
  const subject = `${emoji} Ferni Alert: ${analysis.severity.toUpperCase()} - ${analysis.issue.slice(0, 50)}`;

  const htmlBody = `
<!DOCTYPE html>
<html>
<head>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; color: #333; }
    .container { max-width: 600px; margin: 0 auto; padding: 20px; }
    .header { background: ${analysis.severity === 'critical' ? '#dc3545' : analysis.severity === 'warning' ? '#ffc107' : '#28a745'}; color: white; padding: 20px; border-radius: 8px 8px 0 0; }
    .content { background: #f8f9fa; padding: 20px; border-radius: 0 0 8px 8px; }
    .ferni { color: #4a6741; font-weight: bold; }
    .footer { margin-top: 20px; font-size: 12px; color: #666; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <h2>${emoji} Runtime Alert</h2>
    </div>
    <div class="content">
      <p><span class="ferni">🌿 Ferni says:</span></p>
      <blockquote style="border-left: 3px solid #4a6741; padding-left: 15px; margin: 15px 0;">
        ${ferniMessage}
      </blockquote>
      <p><strong>Severity:</strong> ${analysis.severity}</p>
      <p><strong>Issue:</strong> ${analysis.issue}</p>
      <p><strong>Environment:</strong> ${isContainer ? 'Container' : 'Local'}</p>
      <p><strong>Time:</strong> ${new Date().toLocaleString()}</p>
    </div>
    <div class="footer">
      <p>Sent by Ferni Runtime Watch | <a href="https://voiceai.app">voiceai.app</a></p>
    </div>
  </div>
</body>
</html>`;

  try {
    if (mailgunKey && mailgunDomain) {
      // Mailgun API
      const formData = new URLSearchParams();
      formData.append('from', `Ferni <${fromEmail}>`);
      formData.append('to', toEmail);
      formData.append('subject', subject);
      formData.append(
        'text',
        `${ferniMessage}\n\nSeverity: ${analysis.severity}\nIssue: ${analysis.issue}`
      );
      formData.append('html', htmlBody);

      await fetch(`https://api.mailgun.net/v3/${mailgunDomain}/messages`, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${Buffer.from(`api:${mailgunKey}`).toString('base64')}`,
        },
        body: formData,
      });
      console.log(`  ${colors.dim}(Email sent to ${toEmail})${colors.reset}`);
    } else {
      console.log(`  ${colors.dim}(Email skipped: No email provider configured)${colors.reset}`);
    }
  } catch (error) {
    console.log(
      `  ${colors.dim}(Email notification failed: ${(error as Error).message})${colors.reset}`
    );
  }
}

async function sendSMSAlert(
  ferniMessage: string,
  analysis: { severity: string; issue: string }
): Promise<void> {
  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  const fromNumber = process.env.TWILIO_FROM_NUMBER || process.env.TWILIO_PHONE_NUMBER;
  const toNumber = process.env.FERNI_ALERT_PHONE || process.env.ALERT_PHONE_NUMBER;

  if (!accountSid || !authToken || !fromNumber || !toNumber) {
    console.log(`  ${colors.dim}(SMS skipped: Twilio not configured)${colors.reset}`);
    return;
  }

  // Only send SMS for critical alerts (to avoid SMS spam)
  if (analysis.severity !== 'critical') {
    console.log(`  ${colors.dim}(SMS skipped: Only critical alerts trigger SMS)${colors.reset}`);
    return;
  }

  const emoji = '🚨';
  // SMS needs to be short - max 160 chars ideally
  const shortMessage = ferniMessage.length > 100 ? ferniMessage.slice(0, 97) + '...' : ferniMessage;
  const smsBody = `${emoji} Ferni Alert: ${shortMessage}`;

  try {
    const formData = new URLSearchParams();
    formData.append('To', toNumber);
    formData.append('From', fromNumber);
    formData.append('Body', smsBody);

    const auth = Buffer.from(`${accountSid}:${authToken}`).toString('base64');

    await fetch(`https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: formData,
    });

    console.log(`  ${colors.dim}(SMS sent to ${toNumber.slice(0, -4)}****)${colors.reset}`);
  } catch (error) {
    console.log(
      `  ${colors.dim}(SMS notification failed: ${(error as Error).message})${colors.reset}`
    );
  }
}

export async function sendAllNotifications(
  ferniMessage: string,
  analysis: { severity: string; issue: string },
  isContainer: boolean
): Promise<void> {
  const slackWebhook = process.env.SLACK_WEBHOOK_URL || process.env.FERNI_SLACK_WEBHOOK;

  // Send to all configured channels in parallel
  const promises: Promise<void>[] = [];

  if (slackWebhook) {
    promises.push(sendSlackAlert(slackWebhook, ferniMessage, analysis, isContainer));
  }

  // Always try email (function handles missing config gracefully)
  promises.push(sendEmailAlert(ferniMessage, analysis, isContainer));

  // Always try SMS for critical (function handles missing config and severity check)
  promises.push(sendSMSAlert(ferniMessage, analysis));

  await Promise.allSettled(promises);
}
