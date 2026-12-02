# ---------- build ----------
FROM mcr.microsoft.com/dotnet/sdk:8.0 AS build
WORKDIR /src
# Restore first: this layer stays cached as long as project files don't change.
COPY Pms.sln ./
COPY src/Pms.Domain/Pms.Domain.csproj src/Pms.Domain/
COPY src/Pms.Application/Pms.Application.csproj src/Pms.Application/
COPY src/Pms.Infrastructure/Pms.Infrastructure.csproj src/Pms.Infrastructure/
COPY src/Pms.Api/Pms.Api.csproj src/Pms.Api/
COPY tests/Pms.Tests/Pms.Tests.csproj tests/Pms.Tests/
RUN dotnet restore
COPY . .
# The image is only produced if the test suite passes.
RUN dotnet test tests/Pms.Tests -c Release --no-restore --verbosity minimal \
 && dotnet publish src/Pms.Api -c Release --no-restore -o /app/publish /p:UseAppHost=false

# ---------- runtime ----------
FROM mcr.microsoft.com/dotnet/aspnet:8.0 AS runtime
WORKDIR /app
ENV ASPNETCORE_HTTP_PORTS=8080 \
    DOTNET_RUNNING_IN_CONTAINER=true \
    Logging__Json=true
COPY --from=build /app/publish .
EXPOSE 8080
# Non-root user shipped with the .NET 8 images
USER app
ENTRYPOINT ["dotnet", "Pms.Api.dll"]
