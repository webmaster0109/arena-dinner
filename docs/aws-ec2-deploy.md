# AWS EC2 Production Deployment

This is the recommended first AWS deployment for this project: one Ubuntu EC2
instance running the existing Docker Compose production stack.

The stack on EC2 is:

- Public Nginx reverse proxy on ports `80` and `443`
- Let's Encrypt TLS certificates
- React frontend served by an internal Nginx container
- Django ASGI backend with HTTP and WebSocket routes
- PostgreSQL 16 container with an EBS-backed Docker volume
- Redis 7 container with an EBS-backed Docker volume
- Celery worker and Celery Beat

For higher scale later, move PostgreSQL to Amazon RDS, Redis to ElastiCache, and
put an Application Load Balancer in front. Do not start there unless you need
multi-instance scaling now.

## 1. AWS Resources

Create these in one AWS Region close to your users.

Recommended EC2 baseline:

- AMI: Ubuntu Server LTS
- Instance type: `t3.medium` or better
- Storage: at least `40 GiB` gp3 EBS
- Public IPv4: Elastic IP associated with the instance
- Key pair: create or select an SSH key pair

Security group inbound rules:

```text
Type    Port  Source
SSH     22    your-public-ip/32
HTTP    80    0.0.0.0/0, ::/0
HTTPS   443   0.0.0.0/0, ::/0
```

Do not expose these ports publicly:

```text
8000  Django internal backend
5173  Vite local dev server
5432  PostgreSQL
6379  Redis
```

The compose file only publishes Nginx on `80` and `443`.

## 2. DNS

Point your production domain to the EC2 Elastic IP before requesting SSL:

```text
A      yourdomain.com      <EC2_ELASTIC_IP>
A      www.yourdomain.com  <EC2_ELASTIC_IP>
```

If the domain is in Route 53, create a public hosted zone and add the records
there. If the domain is registered somewhere else, either update that registrar's
DNS records or switch the domain nameservers to Route 53.

Verify DNS from your local machine:

```bash
dig +short yourdomain.com
dig +short www.yourdomain.com
```

Both should return the EC2 Elastic IP.

## 3. Connect To EC2

From your local machine:

```bash
chmod 400 /path/to/key.pem
ssh -i /path/to/key.pem ubuntu@<EC2_ELASTIC_IP>
```

Install Git if the image does not already have it:

```bash
sudo apt-get update
sudo apt-get install -y git
```

Clone the project:

```bash
git clone <your-repository-url> arenadinner
cd arenadinner
```

For a private repository, use a deploy key or a short-lived personal access
token. Do not store GitHub credentials in `.env.prod`.

## 4. Bootstrap The Server

Run the Ubuntu/Docker bootstrap script:

```bash
sudo ./deploy/bootstrap-ubuntu.sh
```

The script installs Docker Engine, Docker Compose plugin, Git, OpenSSL, enables
Docker, opens UFW for SSH/HTTP/HTTPS only, and adds the SSH user to the Docker
group.

Apply Docker group membership:

```bash
newgrp docker
```

Or log out and SSH back in.

Check Docker:

```bash
docker compose version
```

## 5. Create Production Environment

Create `.env.prod`:

```bash
make prod-env
```

Edit `.env.prod` and replace every placeholder.

Core AWS/EC2 values:

```env
DOMAIN=yourdomain.com
WWW_DOMAIN=www.yourdomain.com
ACME_EMAIL=admin@yourdomain.com

DJANGO_DEBUG=False
DJANGO_ALLOWED_HOSTS=yourdomain.com,www.yourdomain.com
DJANGO_CORS_ALLOWED_ORIGINS=https://yourdomain.com,https://www.yourdomain.com
DJANGO_CSRF_TRUSTED_ORIGINS=https://yourdomain.com,https://www.yourdomain.com
DJANGO_WEBSOCKET_ALLOWED_ORIGINS=https://yourdomain.com,https://www.yourdomain.com
APP_BASE_URL=https://yourdomain.com
BACKEND_BASE_URL=https://yourdomain.com

DB_HOST=db
DB_PORT=5432
SSL_MODE=disable

JWT_COOKIE_SECURE=true
JWT_COOKIE_SAMESITE=Lax
JWT_COOKIE_DOMAIN=yourdomain.com

VITE_DISCORD_REDIRECT_URI=https://yourdomain.com/auth/discord-callback.html
```

Generate strong secrets:

```bash
python3 -c "import secrets; print(secrets.token_urlsafe(64))"
python3 -c "import secrets; print(secrets.token_urlsafe(64))"
```

Use different values for:

```env
DJANGO_SECRET_KEY=
DJANGO_JWT_SIGNING_KEY=
```

Generate strong database and Redis passwords:

```bash
openssl rand -base64 48
openssl rand -base64 48
```

Set:

```env
DB_PASSWORD=
REDIS_PASSWORD=
```

Keep `.env.prod` only on the EC2 instance. Do not commit it.

## 6. First SSL Deploy

Make sure DNS points to the Elastic IP before this step.

Test with Let's Encrypt staging first:

```bash
LETSENCRYPT_STAGING=1 make ssl-init
```

If staging succeeds, request the real certificate:

```bash
make ssl-init
```

Check containers:

```bash
make ps
make logs
```

Create the first admin user:

```bash
make createsuperuser
```

Open:

```text
https://yourdomain.com
https://yourdomain.com/admin/
https://yourdomain.com/api/health/
```

## 7. Provider Callback URLs

Configure these with external providers:

```text
Cashfree payment webhook: https://yourdomain.com/api/payments/cashfree/webhook/
Cashfree payout webhook:  https://yourdomain.com/api/payments/cashfree/payout-webhook/
Discord redirect URI:     https://yourdomain.com/auth/discord-callback.html
Google origin:            https://yourdomain.com
Facebook app domain:      yourdomain.com
```

## 8. Updates

For normal deploys:

```bash
ssh -i /path/to/key.pem ubuntu@<EC2_ELASTIC_IP>
cd arenadinner
git pull
make backup
make deploy
make ps
```

The backend container runs migrations and `collectstatic` during startup.

## 9. Backups And Recovery

Create an on-server database backup:

```bash
make backup
```

Backups are written to `backups/` and ignored by Git.

For AWS safety, also enable one or both:

- EBS snapshots for the EC2 volume
- Regular off-server backup copy to S3

Before large migrations or releases:

```bash
make backup
```

## 10. Troubleshooting

Certificate request fails:

- Confirm `A` records return the Elastic IP.
- Confirm the EC2 security group allows inbound `80` and `443`.
- Confirm no placeholder values remain in `.env.prod`.
- Start with staging: `LETSENCRYPT_STAGING=1 make ssl-init`.

Docker permission denied:

```bash
newgrp docker
```

Or log out and SSH back in.

App returns `502`:

```bash
make ps
make logs
docker compose --env-file .env.prod -f docker-compose.prod.yml logs backend --tail=200
```

Database startup fails:

```bash
docker compose --env-file .env.prod -f docker-compose.prod.yml logs db --tail=200
```

Do not open PostgreSQL or Redis in the EC2 security group to debug production.

## References

- AWS EC2 security groups: https://docs.aws.amazon.com/us_en/AWSEC2/latest/UserGuide/ec2-security-groups.html
- AWS Route 53 routing: https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/dns-routing-traffic-to-resources.html
- Ubuntu EC2 launch guide: https://documentation.ubuntu.com/aws/aws-how-to/instances/launch-ubuntu-ec2-instance/
