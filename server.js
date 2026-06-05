require('dotenv').config();
const express = require('express');
const https = require('https');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const FIRECRAWL_API_KEY = process.env.FIRECRAWL_API_KEY;
const COMPOSIO_API_KEY = process.env.COMPOSIO_API_KEY;

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

async function scrapeClubs() {
  const res = await fetch('https://api.firecrawl.dev/v2/scrape', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${FIRECRAWL_API_KEY}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      url: 'https://www.svce.ac.in/student-zone/clubs-societies/',
      formats: ['markdown'],
      onlyMainContent: true
    })
  });

  if (!res.ok) throw new Error(`Firecrawl error: ${res.status}`);
  const data = await res.json();
  const markdown = data.data?.markdown || '';
  return parseClubs(markdown);
}

function parseClubs(markdown) {
  const clubs = [];
  const seen = new Set();
  const lines = markdown.split('\n');
  for (const line of lines) {
    const m = line.match(/^(.+)\]\(https:\/\/www\.svce\.ac\.in\/clubs-activities\//);
    if (m) {
      const name = m[1].trim();
      if (name && !seen.has(name)) {
        seen.add(name);
        clubs.push(name);
      }
    }
  }
  if (clubs.length < 5) return FALLBACK_CLUBS;
  return clubs;
}

const FALLBACK_CLUBS = [
  "Red Ribbon Club", "Youth Red Cross", "Welding Research Cell",
  "Grievance Redressal Cell", "Industry-Institute Interaction CELL",
  "Tribology Research Cell", "Women Empowerment Cell", "CARE – Eco Club",
  "National Cadet Corps (NCC)", "National Service Scheme",
  "Entrepreneurship Promotion & Incubation Center", "Quality Management Center (QMC)",
  "Institution Innovation council (IIC SVCE Sriperumbudur)", "தமிழ் மன்றம் (Tamil Mandram)",
  "Centre for NATIONAL CYBER SAFETY AND SECURITY STANDARDS", "Engineers without border",
  "ISTE Chapter", "CSI-SVCE Students Chapter", "Interdisciplinary Nanotechnology Research Cell",
  "Music Club", "Photo Club", "Rotaract Club", "Automotive Research Cell",
  "IETE", "IEEE", "Sukalp SVCE", "SVCE Science Club",
  "Capacity and Skill Development Cell", "Speakers Forum", "BIS-Student Chapter",
  "SVCE UBA Cell", "ISTD", "Anti-Drug Club"
];

function sendEmailViaComposio(recipientEmail, clubs) {
  const numbered = clubs.map((c, i) => `${i + 1}. ${c}`).join('\n');
  const emailBody = `Hello!\n\nHere is the complete list of Clubs & Societies at\nSri Venkateswara College of Engineering (SVCE):\n\n${numbered}\n\nTotal: ${clubs.length} clubs\n\nSource: https://www.svce.ac.in/student-zone/clubs-societies/\n\nBest regards,\nSVCE Clubs Mailer`;

  return new Promise((resolve, reject) => {
    const payload = JSON.stringify({
      jsonrpc: '2.0',
      method: 'tools/call',
      params: {
        name: 'COMPOSIO_MULTI_EXECUTE_TOOL',
        arguments: {
          tools: [{
            tool_slug: 'GMAIL_SEND_EMAIL',
            arguments: {
              recipient_email: recipientEmail,
              subject: '🎓 SVCE Clubs & Societies – Complete List',
              body: emailBody,
              user_id: 'me'
            }
          }],
          sync_response_to_workbench: false,
          thought: 'Sending SVCE clubs list to user'
        }
      },
      id: Date.now().toString()
    });

    const req = https.request({
      hostname: 'connect.composio.dev',
      path: '/mcp',
      method: 'POST',
      headers: {
        'x-consumer-api-key': COMPOSIO_API_KEY,
        'Content-Type': 'application/json',
        'Accept': 'application/json, text/event-stream',
        'Content-Length': Buffer.byteLength(payload)
      }
    }, (res) => {
      let raw = '';
      res.on('data', c => raw += c);
      res.on('end', () => {
        try {
          for (const line of raw.split('\n')) {
            if (line.startsWith('data:')) {
              const json = JSON.parse(line.slice(5).trim());
              const text = json.result?.content?.[0]?.text;
              if (text) {
                const result = JSON.parse(text);
                if (result.successful) return resolve(result);
                return reject(new Error('Email failed: ' + JSON.stringify(result.error)));
              }
            }
          }
          reject(new Error('Unexpected response format'));
        } catch (e) {
          reject(e);
        }
      });
    });

    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

app.post('/send-clubs', async (req, res) => {
  const { email } = req.body;
  if (!email || !email.includes('@')) {
    return res.status(400).json({ error: 'A valid email address is required.' });
  }

  try {
    console.log(`[${new Date().toISOString()}] Scraping clubs for: ${email}`);
    const clubs = await scrapeClubs();
    console.log(`Found ${clubs.length} clubs. Sending email...`);
    await sendEmailViaComposio(email, clubs);
    console.log(`Email sent successfully to ${email}`);
    res.json({ success: true, clubsCount: clubs.length });
  } catch (err) {
    console.error('Error:', err.message);
    res.status(500).json({ error: 'Something went wrong. Please try again.' });
  }
});

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`✅ SVCE Clubs Mailer running at http://localhost:${PORT}`);
});
