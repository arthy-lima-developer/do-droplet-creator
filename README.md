# Droplet Deploy

A web application that automates DigitalOcean droplet creation with automatic server setup including Cockpit, NVM, Node.js, and Claude Code.

## Features

- **One-click droplet deployment** via DigitalOcean API
- **Real-time progress tracking** with 9 installation steps
- **Automatic server configuration:**
  - User creation with sudo privileges
  - System package updates
  - Cockpit web console (port 9090)
  - UFW firewall configuration
  - NVM (Node Version Manager)
  - Node.js LTS
  - Claude Code CLI (`@anthropic-ai/claude-code`)
- **Modern dark UI** with glassmorphic design
- **Funny status quotes** during deployment

## Installation

```bash
# Clone the repository
git clone <repo-url>
cd do-droplet-creator

# Install dependencies
npm install

# Configure environment (optional)
cp .env.example .env
# Edit .env to change PORT if needed (default: 7847)

# Start the server
npm start
```

## Running with PM2 (Production)

```bash
# Install PM2 globally
npm install -g pm2

# Start the application
pm2 start server.js --name droplet-deploy

# Configure PM2 to start on boot
pm2 startup
pm2 save

# View logs
pm2 logs droplet-deploy
```

## Configuration

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | `7847` | Server port |

## API Endpoints

### POST `/api/create-droplet`
Create a new droplet with automatic setup.

**Request Body:**
```json
{
  "doToken": "your-digitalocean-api-token",
  "dropletName": "my-server",
  "username": "admin",
  "password": "secure-password",
  "region": "nyc3",
  "size": "s-2vcpu-4gb"
}
```

### GET `/api/droplet/:id/status`
Get deployment progress status.

**Headers:**
```
Authorization: Bearer <do-token>
```

### DELETE `/api/droplet/:id`
Delete a droplet.

### GET `/api/regions`
List available regions.

### GET `/api/sizes`
List available droplet sizes.

## Progress Steps

1. **Booting Server** - Droplet is spinning up
2. **Updating System** - Running apt-get update/upgrade
3. **Installing Cockpit** - Web-based server management
4. **Configuring Firewall** - UFW rules for SSH, Cockpit
5. **Installing NVM** - Node Version Manager
6. **Installing Node.js** - Latest LTS version
7. **Installing Claude Code** - AI coding assistant CLI
8. **Finalizing Setup** - Final configurations
9. **Ready!** - Deployment complete

## After Deployment

Once your droplet is ready:

1. **Access Cockpit:** `https://<droplet-ip>:9090`
   - Login with the username/password you configured

2. **SSH Access:** `ssh <username>@<droplet-ip>`
   - Use the password you configured

3. **Use Claude Code:**
   ```bash
   ssh <username>@<droplet-ip>
   claude
   ```

## Tech Stack

- **Backend:** Node.js, Express
- **Frontend:** Vanilla HTML/CSS/JS
- **APIs:** DigitalOcean API v2
- **Process Manager:** PM2

## License

MIT
