const express = require('express');
const axios = require('axios');
const crypto = require('crypto');
const cors = require('cors');
require('dotenv').config();

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static('public'));

// Progress steps definition
const PROGRESS_STEPS = [
  { id: 1, name: 'booting', label: 'Booting Server' },
  { id: 2, name: 'updating', label: 'Updating Packages' },
  { id: 3, name: 'cockpit', label: 'Installing Cockpit' },
  { id: 4, name: 'firewall', label: 'Configuring Firewall' },
  { id: 5, name: 'nvm', label: 'Installing NVM' },
  { id: 6, name: 'nodejs', label: 'Installing Node.js' },
  { id: 7, name: 'claudecode', label: 'Installing Claude Code' },
  { id: 8, name: 'finalizing', label: 'Finalizing Setup' },
  { id: 9, name: 'complete', label: 'Ready!' }
];

// Generate cloud-init script with progress tracking
function generateCloudInit(username, password) {
  // Escape special characters for shell
  const escapedPassword = password.replace(/'/g, "'\\''");

  return `#cloud-config
ssh_pwauth: true

write_files:
  - path: /var/www/status/index.html
    content: |
      {"step":1,"name":"booting","done":false}
    permissions: '0644'

  - path: /etc/systemd/system/status-server.service
    content: |
      [Unit]
      Description=Setup Status Server
      After=network.target

      [Service]
      Type=simple
      WorkingDirectory=/var/www/status
      ExecStart=/usr/bin/python3 -m http.server 8080
      Restart=always

      [Install]
      WantedBy=multi-user.target
    permissions: '0644'

runcmd:
  # Create status directory and start status server
  - mkdir -p /var/www/status
  - echo '{"step":1,"name":"booting","done":false}' > /var/www/status/index.html
  - systemctl daemon-reload
  - systemctl enable --now status-server.service
  - ufw allow 8080/tcp

  # Create user with useradd (using -N to skip creating a group with same name)
  - useradd -m -s /bin/bash -N -G sudo ${username}
  - echo '${username}:${escapedPassword}' | chpasswd
  - echo '${username} ALL=(ALL) NOPASSWD:ALL' > /etc/sudoers.d/${username}
  - chmod 440 /etc/sudoers.d/${username}

  # Step 2: Updating packages
  - echo '{"step":2,"name":"updating","done":false}' > /var/www/status/index.html
  - apt-get update
  - DEBIAN_FRONTEND=noninteractive apt-get upgrade -y

  # Step 3: Installing Cockpit
  - echo '{"step":3,"name":"cockpit","done":false}' > /var/www/status/index.html
  - DEBIAN_FRONTEND=noninteractive apt-get install -y cockpit curl ufw
  - systemctl enable --now cockpit.socket

  # Step 4: Configuring Firewall
  - echo '{"step":4,"name":"firewall","done":false}' > /var/www/status/index.html
  - ufw allow 22/tcp
  - ufw allow 9090/tcp
  - ufw --force enable

  # Step 5: Installing NVM
  - echo '{"step":5,"name":"nvm","done":false}' > /var/www/status/index.html
  - sudo -u ${username} bash -c 'curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.39.7/install.sh | bash'

  # Step 6: Installing Node.js
  - echo '{"step":6,"name":"nodejs","done":false}' > /var/www/status/index.html
  - sudo -u ${username} bash -c 'export NVM_DIR="$HOME/.nvm" && [ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh" && nvm install --lts'

  # Step 7: Installing Claude Code
  - echo '{"step":7,"name":"claudecode","done":false}' > /var/www/status/index.html
  - sudo -u ${username} bash -c 'export NVM_DIR="$HOME/.nvm" && [ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh" && npm install -g @anthropic-ai/claude-code'

  # Step 8: Finalizing
  - echo '{"step":8,"name":"finalizing","done":false}' > /var/www/status/index.html
  - sed -i '/^root$/d' /etc/cockpit/disallowed-users 2>/dev/null || true
  - systemctl restart cockpit.socket

  # Step 9: Complete - stop status server and close port
  - echo '{"step":9,"name":"complete","done":true}' > /var/www/status/index.html
  - sleep 5
  - systemctl stop status-server.service
  - systemctl disable status-server.service
  - ufw deny 8080/tcp

final_message: "Droplet setup complete!"
`;
}

// Create droplet endpoint
app.post('/api/create-droplet', async (req, res) => {
  try {
    const { username, password, doToken, dropletName, region, size } = req.body;

    if (!username || !password || !doToken) {
      return res.status(400).json({
        success: false,
        error: 'Username, password, and DigitalOcean token are required'
      });
    }

    const cloudInit = generateCloudInit(username, password);

    const response = await axios.post('https://api.digitalocean.com/v2/droplets', {
      name: dropletName || `droplet-${Date.now()}`,
      region: region || 'nyc3',
      size: size || 's-2vcpu-4gb',
      image: 'ubuntu-24-04-x64',
      user_data: cloudInit,
      tags: ['auto-created']
    }, {
      headers: {
        'Authorization': `Bearer ${doToken}`,
        'Content-Type': 'application/json'
      }
    });

    const droplet = response.data.droplet;

    res.json({
      success: true,
      dropletId: droplet.id,
      dropletName: droplet.name,
      steps: PROGRESS_STEPS
    });

  } catch (error) {
    console.error('Error creating droplet:', error.response?.data || error.message);
    res.status(500).json({
      success: false,
      error: error.response?.data?.message || error.message
    });
  }
});

// Get droplet status with progress
app.get('/api/droplet/:id/status', async (req, res) => {
  try {
    const { id } = req.params;
    const doToken = req.headers.authorization?.replace('Bearer ', '');

    if (!doToken) {
      return res.status(400).json({ success: false, error: 'Token required' });
    }

    // Get droplet info from DO
    const dropletRes = await axios.get(`https://api.digitalocean.com/v2/droplets/${id}`, {
      headers: { 'Authorization': `Bearer ${doToken}` }
    });

    const droplet = dropletRes.data.droplet;
    const publicIp = droplet.networks.v4.find(n => n.type === 'public')?.ip_address;

    // If no IP yet, still booting
    if (!publicIp) {
      return res.json({
        success: true,
        status: 'booting',
        step: 1,
        stepName: 'booting',
        ip: null,
        done: false
      });
    }

    // Try to get progress from droplet's status server
    try {
      const statusRes = await axios.get(`http://${publicIp}:8080/`, { timeout: 3000 });
      const progress = typeof statusRes.data === 'string'
        ? JSON.parse(statusRes.data)
        : statusRes.data;

      return res.json({
        success: true,
        status: droplet.status,
        step: progress.step,
        stepName: progress.name,
        ip: publicIp,
        cockpitUrl: progress.done ? `https://${publicIp}:9090` : null,
        done: progress.done
      });
    } catch (statusError) {
      // Status server not ready or already shut down
      // If we can't reach status server, check if cockpit is up
      try {
        await axios.get(`https://${publicIp}:9090/`, {
          timeout: 3000,
          httpsAgent: new (require('https').Agent)({ rejectUnauthorized: false })
        });
        // Cockpit is responding, setup is complete
        return res.json({
          success: true,
          status: 'active',
          step: 9,
          stepName: 'complete',
          ip: publicIp,
          cockpitUrl: `https://${publicIp}:9090`,
          done: true
        });
      } catch {
        // Neither status server nor cockpit responding, still early in boot
        return res.json({
          success: true,
          status: droplet.status,
          step: 1,
          stepName: 'booting',
          ip: publicIp,
          done: false
        });
      }
    }

  } catch (error) {
    console.error('Error getting status:', error.message);
    res.status(500).json({
      success: false,
      error: error.response?.data?.message || error.message
    });
  }
});

// Delete droplet endpoint
app.delete('/api/droplet/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const doToken = req.headers.authorization?.replace('Bearer ', '');

    if (!doToken) {
      return res.status(400).json({ success: false, error: 'Token required' });
    }

    await axios.delete(`https://api.digitalocean.com/v2/droplets/${id}`, {
      headers: { 'Authorization': `Bearer ${doToken}` }
    });

    res.json({ success: true, message: 'Droplet deleted' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// List regions
app.get('/api/regions', async (req, res) => {
  try {
    const doToken = req.headers.authorization?.replace('Bearer ', '');
    if (!doToken) return res.status(400).json({ success: false, error: 'Token required' });

    const response = await axios.get('https://api.digitalocean.com/v2/regions', {
      headers: { 'Authorization': `Bearer ${doToken}` }
    });

    const regions = response.data.regions
      .filter(r => r.available)
      .map(r => ({ slug: r.slug, name: r.name }));

    res.json({ success: true, regions });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// List sizes
app.get('/api/sizes', async (req, res) => {
  try {
    const doToken = req.headers.authorization?.replace('Bearer ', '');
    if (!doToken) return res.status(400).json({ success: false, error: 'Token required' });

    const response = await axios.get('https://api.digitalocean.com/v2/sizes', {
      headers: { 'Authorization': `Bearer ${doToken}` }
    });

    const sizes = response.data.sizes
      .filter(s => s.available)
      .map(s => ({
        slug: s.slug,
        description: `${s.vcpus} vCPU, ${s.memory/1024}GB RAM, ${s.disk}GB SSD - $${s.price_monthly}/mo`
      }));

    res.json({ success: true, sizes });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
