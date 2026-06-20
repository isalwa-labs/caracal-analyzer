# Caracal Analyzer

A small toolkit for analyzing Caracal data with a Python backend and a React + Vite frontend.

## Repository layout

- `caracal_server.py` — Python backend entrypoint
- `caracal-frontend/` — React + Vite frontend

## Requirements

- Python 3.9+
- Node.js 16+ (npm or yarn)

## Running

- Start the backend (from the repo root):

```powershell
python caracal_server.py
```

- Run the frontend:

```bash
cd caracal-frontend
npm install
npm run dev
```

Open the frontend at the address shown by Vite (usually `http://localhost:5173`).

## Build

To build the frontend for production:

```bash
cd caracal-frontend
npm run build
```

## Notes

See [caracal_server.py](caracal_server.py) for backend details and the `caracal-frontend` folder for the frontend source.
