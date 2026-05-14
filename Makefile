COMPOSE = docker compose --env-file .env.prod -f docker-compose.prod.yml

.PHONY: prod-env deploy ssl-init ssl-renew logs ps restart stop migrate createsuperuser shell backup

prod-env:
	@test -f .env.prod || cp .env.prod.example .env.prod
	@echo "Created .env.prod. Fill every placeholder before deploying."

deploy:
	./deploy/deploy.sh

ssl-init:
	./deploy/init-letsencrypt.sh

ssl-renew:
	./deploy/renew-certificates.sh

logs:
	$(COMPOSE) logs -f --tail=200

ps:
	$(COMPOSE) ps

restart:
	$(COMPOSE) up -d --build

stop:
	$(COMPOSE) down

migrate:
	$(COMPOSE) exec backend python manage.py migrate --noinput

createsuperuser:
	$(COMPOSE) exec backend python manage.py createsuperuser

shell:
	$(COMPOSE) exec backend python manage.py shell

backup:
	./deploy/backup-postgres.sh
