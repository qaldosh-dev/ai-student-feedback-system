FROM node:24-alpine AS frontend-build
WORKDIR /build/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/index.html frontend/tsconfig.json frontend/vite.config.ts ./
COPY frontend/src/ ./src/
RUN npm run build

FROM maven:3.9-eclipse-temurin-21 AS backend-build
WORKDIR /build/backend
COPY backend/pom.xml ./
RUN mvn -B -ntp -Pdb-migrations dependency:go-offline
COPY backend/src/main/ ./src/main/
COPY --from=frontend-build /build/frontend/dist/ ./src/main/resources/static/
RUN mvn -B -ntp -DskipTests package

FROM eclipse-temurin:21-jre
ENV PATH="/opt/maven/bin:${PATH}" \
    SPRING_PROFILES_ACTIVE=db-managed,hosted \
    SCHEDULE_UPLOAD_DIR=/var/lib/student-feedback/schedules
WORKDIR /app
RUN mkdir -p /var/lib/student-feedback && chown 10001:10001 /var/lib/student-feedback
COPY --from=backend-build /usr/share/maven/ /opt/maven/
COPY --from=backend-build --chown=10001:10001 /root/.m2/repository/ /opt/maven-repo/
COPY --from=backend-build /build/backend/pom.xml ./
COPY --from=backend-build /build/backend/src/main/resources/db/migration/ ./src/main/resources/db/migration/
COPY --from=backend-build /build/backend/target/student-feedback-*.jar ./app.jar
COPY deploy/start.sh ./start.sh
RUN sed -i 's/\r$//' /app/start.sh
USER 10001:10001
EXPOSE 8080
ENTRYPOINT ["sh", "/app/start.sh"]
