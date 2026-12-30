FROM maven:3.9-eclipse-temurin-21 AS build
WORKDIR /app
COPY pom.xml .
COPY src src
RUN mvn -B verify

FROM eclipse-temurin:21-jre-alpine
RUN apk add --no-cache nodejs
WORKDIR /app
COPY --from=build /app/target/central-ops-1.0.0.jar app.jar
USER 65534:65534
EXPOSE 8080
ENTRYPOINT ["java", "-jar", "app.jar"]
