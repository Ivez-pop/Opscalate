# Opscalate

Opscalate is a Forge app for Jira that gives business and support teams the context behind escalated issues.

## Prerequisites

- Node.js 22.x or 24.x (Forge CLI does not support other versions)
- An Atlassian account with access to the `Opscalate` Developer Space
- Access to the development Jira site (`ivez.atlassian.net`)

## Setup

1. Install Node.js 24 with nvm:

   ```bash
   nvm install 24
   nvm use 24
   ```

2. Install the Forge CLI:

   ```bash
   npm install -g @forge/cli
   forge --version
   ```

3. Log in with an Atlassian API token. Create one at https://go.atlassian.com/forge-cli-api-token:

   ```bash
   forge login
   ```

4. Clone the repository and install dependencies:

   ```bash
   git clone https://github.com/Ivez-pop/Opscalate.git
   cd Opscalate
   npm install
   ```

5. Deploy to the development environment:

   ```bash
   forge deploy
   ```

The app is already installed on `ivez.atlassian.net`. If you use a different site, run `forge install` and choose that site.

## Development

Run the local tunnel, then open any issue on the development site. The issue panel loads your local code, so changes appear without redeploying:

```bash
forge tunnel
```

Edit the frontend in `src/frontend/` and the backend resolvers in `src/resolvers/`. Run `forge deploy` when you want changes in the development environment without the tunnel.

## Troubleshooting

- `forge: command not found`: the global Forge install belongs to a different Node version. Run `nvm use 24`, then `npm install -g @forge/cli` again.
- Peer dependency warnings during `npm install`: expected. Do not run `npm audit fix --force`.

## Support

See https://developer.atlassian.com/platform/forge/get-help/ for Forge help.