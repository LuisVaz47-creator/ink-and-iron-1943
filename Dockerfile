FROM python:3.12-slim
WORKDIR /app
COPY . .
ENV PORT=8093
EXPOSE 8093
CMD ["python", "-u", "server.py"]
