#!/bin/sh
set -eu

: "${DB_URL:?Set DB_URL to the hosted PostgreSQL JDBC URL}"
: "${DB_USERNAME:?Set DB_USERNAME for hosted PostgreSQL}"
: "${DB_PASSWORD:?Set DB_PASSWORD for hosted PostgreSQL}"

mvn -B -ntp -Dmaven.repo.local=/opt/maven-repo -Pdb-migrations flyway:migrate
exec java -XX:MaxRAMPercentage=55 -jar /app/app.jar
