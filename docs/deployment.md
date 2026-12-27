# راهنمای استقرار و عملیات

## معماری

`Internet → Nginx/TLS → Next.js web + Fastify API → PostgreSQL`. فایل `Dockerfile` targetهای مستقل `web`، `api` و `proxy` می‌سازد؛ image وب خروجی standalone خود Next.js را اجرا می‌کند و به build محلی میزبان وابسته نیست. `docker-compose.production.example.yml` یک PostgreSQL و استقرار نمونهٔ cloud-vendor-neutral ارائه می‌دهد. این طراحی برای یک replica ساده است؛ در چند replica باید rate limit مشترک و یک pooler مدیریت‌شده در سطح زیرساخت انتخاب شود.

## محیط‌ها و secrets

- development: `.env.example`، mock/sandbox، seed دستی و cookie توسعه.
- test: PostgreSQL جدا، migration deploy و providerهای mock.
- staging: `.env.staging.example`، DB و secret جدا، بدون credential تولید.
- production: `.env.production.example` به‌عنوان template؛ secret واقعی فقط در secret manager محیط است و هرگز commit نمی‌شود.

production برای `DATABASE_URL`، URLهای HTTPS، allow-list صریح `TRUST_PROXY`، metadata انتشار و secret mock payment (در صورت فعال بودن mock) fail-closed است. seed هیچ‌وقت در startup تولید اجرا نمی‌شود.

## ترتیب انتشار

1. CI سبز، audit و بررسی migration.
2. ساخت artifact و ثبت `APP_VERSION`/`GIT_SHA`/`BUILD_TIME`؛ اجرای `RELEASE_CHECK_DATABASE=true npm run release:check` روی runner دارای دسترسی DB، migration status و readiness را هم fail-closed بررسی می‌کند.
3. backup با `npm run db:backup` و بررسی فضای restore.
4. اجرای `npm run db:migrate:deploy`؛ هرگز `db:migrate` در production. در استقرار کانتینری، target مستقل `migrate` را از همان commit بسازید و به‌صورت job یک‌باره با `DATABASE_URL` شبکهٔ خصوصی اجرا کنید؛ این image ابزار Prisma را دارد و به دسترسی npm روی میزبان production وابسته نیست.
5. اجرای نسخهٔ جدید و بررسی `/health/live` و `/health/ready`.
6. cutover در reverse proxy، سپس smoke تست auth، search، checkout sandbox و provider status.
7. پایش logها و backlogهای reconciliation.

## استقرار خودکار از GitHub Actions

Workflow `Deploy production` پس از موفقیت کامل Workflow `CI` برای Push شاخهٔ `main` اجرا می‌شود. کامیت‌های ناموفق، Pull Requestها و اجرای CI برای شاخه‌های دیگر به production راه پیدا نمی‌کنند. قفل concurrency نیز اجازه نمی‌دهد دو انتشار هم‌زمان روی VPS اجرا شوند. اجرای دستی همان Workflow برای بازیابی عملیاتی در دسترس است و ref یا SHA ورودی باید عضوی از `origin/main` باشد.

Job استقرار به GitHub Environment با نام `production` متصل است و فقط دو Secret محیطی می‌خواهد:

- `PRODUCTION_SSH_PRIVATE_KEY`: کلید خصوصی اختصاصی و بدون passphrase کاربر محدود `deploy`.
- `PRODUCTION_SSH_KNOWN_HOSTS`: خروجی تأییدشدهٔ host key سرور؛ Workflow هرگز `StrictHostKeyChecking` را خاموش نمی‌کند.

روی VPS، checkout در `/opt/kiashi/app` نگهداری می‌شود. اسکریپت فایل `.env.production` و فایل Compose دارای سرویس‌های `app`، `web` و `postgres` را از نام‌های استاندارد زیر `/opt/kiashi` پیدا و پیش از هر تغییری اعتبارسنجی می‌کند. سرویس `migrate` اختیاری است؛ اگر در Compose تعریف نشده باشد، image مهاجرت یک‌باره روی همان شبکه خصوصی PostgreSQL اجرا می‌شود. در استقرار خودکار، GitHub Actions روی runner برای همان کامیت تأییدشده و دامنهٔ اصلی، سه ایمیج API، وب و migration را می‌سازد و با SSH به Docker سرور می‌فرستد. فقط انتقال ناموفق تا سه بار تلاش می‌شود. اسکریپت سرور در حالت `prebuilt` بعد از دریافت کامیت، شناسهٔ کامل آن را با برچسب هر سه ایمیج تطبیق می‌دهد. اگر ایمیجی موجود نباشد یا شناسه نخواند، انتشار قبل از تغییر سرویس‌ها متوقف می‌شود. اجرای مستقیم اسکریپت با سه آرگومان قبلی همچنان ایمیج‌ها را روی سرور می‌سازد. مهلت اجرای کل فرایند خودکار ۱۲۰ دقیقه است. قبل از migration یک dump در `/opt/kiashi/backups` گرفته می‌شود، metadata انتشار ثبت می‌شود و health داخلی و عمومی بررسی می‌شود. اگر تعویض کانتینرها شکست بخورد، imageها و metadata نسخهٔ قبلی به‌صورت best-effort بازیابی می‌شوند؛ restore خودکار دیتابیس عمداً انجام نمی‌شود.

کلید Deploy باید فقط همان دسترسی‌های لازم برای checkout و اجرای بدون تعامل `sudo -n` برای اسکریپت استقرار، Docker Compose و مسیرهای محافظت‌شدهٔ `/opt/kiashi` را داشته باشد. Workflow هیچ رمز sudoای ذخیره نمی‌کند. تغییر IP، کاربر، پورت یا مسیر production باید هم‌زمان در `.github/workflows/deploy-production.yml` و زیرساخت VPS اعمال شود.

## migration و rollback

برای تغییرهای حساس از الگوی expand → deploy کد سازگار → backfill محدود و قابل تکرار → cutover → contract استفاده کنید. migrationهای destructive یا دارای lock طولانی باید جداگانه review شوند. rollback کد فقط تا زمانی امن است که schema backward-compatible باشد؛ بعد از migration ناسازگار، forward-fix و restore بررسی‌شده تنها راه است.

## backup و restore

`DATABASE_URL=... BACKUP_DIR=... npm run db:backup` با `pg_dump --format=custom` فایل timestamped می‌سازد و credential را چاپ نمی‌کند. پارامتر Prisma یعنی `schema` پیش از فراخوانی ابزار PostgreSQL حذف می‌شود. برای آزمون، `BACKUP_FILE=... RESTORE_ADMIN_DATABASE_URL=... npm run db:restore:verify` را اجرا کنید. اتصال admin باید به DB نگهداری مانند `postgres` اشاره کند و نباید همان `DATABASE_URL` فعال باشد. script یک database با نام تصادفی می‌سازد، restore و integrity check را انجام می‌دهد و در `finally` آن را حذف می‌کند؛ فقط برای بررسی دستی می‌توان `RESTORE_VERIFY_KEEP=true` داد.

baseline عملیاتی: backup منطقی روزانه، backup پیش از migration، retention قابل تنظیم، نگهداری رمزنگاری‌شدهٔ خارج از این repository و restore drill دوره‌ای.

## اتصال PostgreSQL

هر process یک PrismaClient singleton دارد و در shutdown disconnect می‌شود. برای یک replica، connection limit را با ظرفیت PostgreSQL و تعداد workerها هماهنگ کنید؛ در چند replica، سقف مجموع connectionها و نیاز به pooler مدیریت‌شده را پیش از scale بررسی کنید. pooler جدیدی در این فاز اضافه نشده است.

## health، logs و shutdown

- `/health/live`: فقط زنده بودن process.
- `/health/ready`: اتصال PostgreSQL را بررسی می‌کند.
- `/health/version`: فقط version، SHA و زمان build.
- `/api/health/providers`: وضعیت safe providerها، بدون secret و URL خصوصی.

Fastify با Pino JSON، request id، route، status و duration log می‌کند و authorization، cookie، token، OTP، secret، passport، nationalId و دادهٔ پرداخت را redact می‌کند. SIGTERM/SIGINT ابتدا پذیرش کار جدید را متوقف می‌کند، سپس Fastify و Prisma را حداکثر طی ۱۰ ثانیه می‌بندد.

## proxy، cache و TLS

`ops/nginx.example.conf` فقط نمونه است: HTTP به HTTPS redirect، HSTS و CSP/security header، forwarding header، body limit، gzip، cache immutable برای `/assets/` و no-store برای API/health/auth/payment callback. `TRUST_PROXY` باید IP/CIDR دقیق proxyهایی باشد که headerهای forwarded را overwrite می‌کنند؛ compose نمونه برای این کار subnet ثابت دارد.

### دامنهٔ اصلی کیاشی

در VPS، کانفیگ فعال Nginx از `/opt/kiashi/nginx` به کانتینر proxy وصل می‌شود. SNI دامنهٔ `kiashi.ir` و `www.kiashi.ir` از گواهی `/opt/kiashi/certs/kiashi.ir` استفاده می‌کند. آدرس `www` به دامنهٔ اصلی هدایت می‌شود و گواهی مستقیم IP جداست. هر دو گواهی برای HTTP-01 از `/opt/kiashi/acme` استفاده می‌کنند.

`ops/manage-domain-certificate.sh` در `/usr/local/sbin/kiashi-manage-domain-certificate` نصب می‌شود و واحدهای `kiashi-domain-certificate` در `ops/systemd` تمدید را اجرا می‌کنند. Workflow انتشار از `https://kiashi.ir` برای ساخت، تنظیم origin و بررسی نسخهٔ عمومی استفاده می‌کند.

### HTTPS مستقیم روی IP عمومی

برای استقرار بدون دامنه، `ops/nginx.example.conf` مسیر HTTP-01 را از `/var/www/certbot` ارائه می‌کند و `ops/manage-ip-certificate.sh` صدور و تمدید گواهی کوتاه‌مدت IP را با Certbot 5.4 انجام می‌دهد. گواهی IP فقط حدود شش روز اعتبار دارد؛ بنابراین timer دو بار در روز renewal را بررسی می‌کند و پس از جایگزینی اتمیک certificate، پیکربندی Nginx را اعتبارسنجی و reload می‌کند.

روی میزبان production:

```sh
sudo install -m 0755 ops/manage-ip-certificate.sh /usr/local/sbin/kiashi-manage-ip-certificate
sudo install -m 0644 ops/systemd/kiashi-ip-certificate.service /etc/systemd/system/
sudo install -m 0644 ops/systemd/kiashi-ip-certificate.timer /etc/systemd/system/
sudo sh -c 'printf "%s\n" "KIASHI_PUBLIC_IP=203.0.113.10" > /opt/kiashi/env/certificate.env'
sudo chmod 0600 /opt/kiashi/env/certificate.env
sudo KIASHI_PUBLIC_IP=203.0.113.10 kiashi-manage-ip-certificate issue
sudo systemctl daemon-reload
sudo systemctl enable --now kiashi-ip-certificate.timer
```

پیش از اجرای `issue`، reverse proxy جدید باید بالا باشد و volume مسیر ACME به `/var/www/certbot` متصل شده باشد. `SITE_URL`، `WEB_ORIGIN` و `API_PUBLIC_URL` نیز باید روی همان `https://IP` تنظیم شوند. IP نمونهٔ مستندات را با IP واقعی جایگزین کنید؛ certificate و کلید خصوصی نباید commit شوند.

در production فرانت از same-origin مسیر `/api` استفاده می‌کند و `API_INTERNAL_URL` فقط برای rewrite داخلی Next.js به Fastify است. secret نباید با متغیرهای عمومی وارد bundle مرورگر شود. image وب خروجی standalone Next.js را اجرا می‌کند و TypeScript server نیز source map عمومی منتشر نمی‌کند؛ stack کامل فقط در log داخلی محیط اجرا می‌ماند.

اگر میزبان production دسترسی خروجی registry نداشته باشد، workflow دستی `Offline image bundle` همان targetهای release، PostgreSQL و image آزمون Docker را با SHA کامیت در یک artifact کوتاه‌عمر قرار می‌دهد. checksum همراه bundle باید پیش از `docker load` بررسی شود؛ artifact شامل secret نیست و فایل env همچنان فقط روی میزبان نگهداری می‌شود.

## reconciliation و scheduler

`reconcile:payments` و `reconcile:bookings` را با cron یا scheduler vendor-neutral اجرا کنید؛ هر run یک run id داشته باشد، batch محدود و overlap-safe باشد و exit code خطا را منتقل کند. اجرای هم‌زمان با idempotency keyهای DB همگرا می‌شود. rate limit فعلی process-local است: برای یک replica مناسب است و در چند replica globally consistent نیست؛ Redis در این فاز اضافه نشده است.

## failure drills

DB unavailable باید readiness را 503 کند؛ provider unavailable باید safe provider error بدهد؛ env ناقص production باید قبل از start fail شود؛ mock payment و provider stub در production endpoint فعال ندارند؛ SIGTERM باید بدون قطع ناگهانی Prisma خارج شود. جزئیات checklist در `docs/production-checklist.md` است.

گواهی command-by-command آخرین release، محدودیت‌های محیط و ماتریس production در `docs/phase-26-release-readiness.md` ثبت می‌شود. Docker certification باید شامل build targetهای `web`، `api` و `proxy`، `nginx -t`، same-origin `/api`، static assets و smoke مسیرهای customer/merchant/backoffice باشد.
