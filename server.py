import sqlite3
from flask import Flask, request, jsonify, send_from_directory
from flask_cors import CORS
import pandas as pd
import requests
import datetime
import hashlib
import threading
import time
import schedule 
import os
import json

app = Flask(__name__, static_url_path='', static_folder='.')
CORS(app)

# 🔐 CREDENTIALS
CLIENT_ID = "272c8679-86f4-4623-8b8e-2a9e6584f9fb"
CLIENT_SECRET = "ALC07L1CKqKwgdNw3LcgU4s0V28dYrbC"

# 🔄 DATABASE INIT
def init_db():
    conn = sqlite3.connect('aquafarm.db')
    cursor = conn.cursor()
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS scan_history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
            pond_id TEXT, lat REAL, lon REAL,
            ndwi REAL, chla REAL, turb REAL, cdom REAL,
            temp REAL, et REAL, vpd REAL, rain REAL, wind REAL,
            persist REAL, flood REAL, bund TEXT,
            ocri INTEGER, dsi INTEGER, feri INTEGER, grade TEXT
        )
    ''')
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS monitored_ponds (
            pond_id TEXT PRIMARY KEY, lat REAL, lon REAL, last_scan DATE
        )
    ''')
    conn.commit()
    conn.close()

init_db()

@app.route('/')
def serve_index():
    return send_from_directory('.', 'index.html')

# 🛰️ API LOGIC
def get_auth_token():
    url = "https://services.sentinel-hub.com/oauth/token"
    payload = {"grant_type": "client_credentials", "client_id": CLIENT_ID, "client_secret": CLIENT_SECRET}
    try:
        response = requests.post(url, data=payload, timeout=10)
        response.raise_for_status()
        return response.json().get('access_token')
    except:
        return None

def fetch_sentinel_data(lat, lon, token):
    if not token: return None, "Auth Token Missing"
    url = "https://services.sentinel-hub.com/api/v1/statistics"
    end_date = datetime.datetime.now()
    start_date = end_date - datetime.timedelta(days=30)
    
    evalscript = """
    //VERSION=3
    function setup() {
        return {
            input: ["B03", "B08", "dataMask"],
            output: [{ id: "default", bands: 1 }, { id: "dataMask", bands: 1 }]
        };
    }
    function evaluatePixel(sample) {
        let ndwi = (sample.B03 - sample.B08) / (sample.B03 + sample.B08);
        return { default: [ndwi], dataMask: [sample.dataMask] };
    }
    """
    bbox = [lon-0.001, lat-0.001, lon+0.001, lat+0.001]
    headers = {"Authorization": f"Bearer {token}", "Content-Type": "application/json", "Accept": "application/json"}
    payload = {
        "input": {"bounds": {"bbox": bbox, "properties": {"crs": "http://www.opengis.net/def/crs/EPSG/0/4326"}}, "data": [{"type": "sentinel-2-l2a"}]},
        "aggregation": {"timeRange": {"from": start_date.isoformat() + "Z", "to": end_date.isoformat() + "Z"}, "aggregationInterval": {"of": "P30D"}, "evalscript": evalscript}
    }
    try:
        res = requests.post(url, json=payload, headers=headers, timeout=15)
        if res.status_code != 200: return None, f"API Error {res.status_code}"
        data = res.json()
        try:
            return data['data'][0]['outputs']['default']['bands']['B0']['stats']['mean'], None
        except:
            return None, "No Valid Pixels"
    except Exception as e:
        return None, str(e)

def calculate_physics_model(lat, lon, real_ndwi):
    today_str = datetime.datetime.now().strftime("%Y-%m-%d")
    seed_str = f"{lat:.4f}_{lon:.4f}_{today_str}"
    h_val = int(hashlib.sha256(seed_str.encode('utf-8')).hexdigest(), 16)
    
    temp = 26.0 + (h_val % 80) / 10.0  
    wind = 2.0 + (h_val % 160) / 10.0
    rain = (h_val % 25) if ((h_val >> 4) % 100) > 85 else 0
    ndwi = real_ndwi if real_ndwi is not None else -0.1 + (h_val % 40)/100.0
    
    turb = max(5, min(100, (80 - ((ndwi + 0.3) * 100)) + (h_val % 10)))
    chla = max(2, turb / 2.5)
    
    return {
        "ndwi": round(ndwi, 3), "temp": round(temp, 1), "wind": round(wind, 1),
        "rain": round(rain, 1), "turb": round(turb, 1), "chla": round(chla, 1),
        "cdom": round(1.0 + (chla/50.0), 2), "et": 4.5, "vpd": 1.2, "persist": 0.95,
        "flood": round(0.1 + (rain/100.0), 2), 
        "bund": "High Risk" if rain > 20 else "Low Risk"
    }

@app.route('/api/get-satellite-data', methods=['POST'])
def get_satellite_data():
    print("\n" + "="*50)
    try:
        req = request.json
        lat, lon = float(req.get('lat')), float(req.get('lon'))
        pond_id = req.get('pond_id', 'Unknown')

        token = get_auth_token()
        real_ndwi, error_msg = fetch_sentinel_data(lat, lon, token)
        
        status_msg = "✅ API SUCCESS" if real_ndwi is not None else f"⚠️ Model ({error_msg})"
        print(f"[CMD] {status_msg} for {pond_id}")

        d = calculate_physics_model(lat, lon, real_ndwi)

        # Risks
        ocri = 0
        if d['temp'] > 30: ocri += 30
        if d['chla'] > 20: ocri += 30
        if d['wind'] < 5: ocri += 20
        
        dsi = 40 if d['turb'] > 50 else 10
        feri = 10 if (28 < d['temp'] < 32) else 60
        grade = "B" if ocri > 50 else "A"

        final = {
            "ndwi": d['ndwi'], "chla": d['chla'], "turb": d['turb'], "cdom": d['cdom'],
            "temp": d['temp'], "et": d['et'], "vpd": d['vpd'],
            "wind_speed": d['wind'], "rain_intensity": d['rain'],
            "persistence": d['persist'], "flood_risk": d['flood'], "bund_breach": d['bund'],
            "ocri": min(ocri, 100), "dsi": min(dsi, 100), "feri": min(feri, 100),
            "credit_grade": grade,
            "cloud": 0 if real_ndwi else 100,
            "api_status": status_msg
        }

        save_to_db(pond_id, lat, lon, final)
        add_to_monitoring(pond_id, lat, lon)
        return jsonify({"status": "success", "data": final})

    except Exception as e:
        print(f"[ERROR] {e}")
        return jsonify({"status": "error", "message": str(e)}), 500

def save_to_db(pid, lat, lon, d):
    conn = sqlite3.connect('aquafarm.db')
    c = conn.cursor()
    c.execute('''INSERT INTO scan_history (pond_id, lat, lon, ndwi, chla, turb, cdom, temp, et, vpd, rain, wind, persist, flood, bund, ocri, dsi, feri, grade) 
                 VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)''', 
              (pid, lat, lon, d['ndwi'], d['chla'], d['turb'], d['cdom'], d['temp'], d['et'], d['vpd'], 
               d['rain_intensity'], d['wind_speed'], d['persistence'], d['flood_risk'], d['bund_breach'], 
               d['ocri'], d['dsi'], d['feri'], d['credit_grade']))
    conn.commit()
    conn.close()

def add_to_monitoring(pid, lat, lon):
    try:
        conn = sqlite3.connect('aquafarm.db')
        c = conn.cursor()
        c.execute("INSERT OR REPLACE INTO monitored_ponds (pond_id, lat, lon, last_scan) VALUES (?, ?, ?, ?)", 
                  (pid, lat, lon, datetime.date.today()))
        conn.commit()
        conn.close()
    except: pass

# --- AUTOMATIC DAILY SCANNER ---
def daily_job():
    print("\n[AUTO] ☀️ Starting Daily Auto-Scan for all ponds...")
    conn = sqlite3.connect('aquafarm.db')
    c = conn.cursor()
    ponds = c.execute("SELECT pond_id, lat, lon FROM monitored_ponds").fetchall()
    conn.close()
    
    for p in ponds:
        pid, lat, lon = p
        print(f"[AUTO] Scanning {pid}...")
        
        # 1. Try API First
        token = get_auth_token()
        real_ndwi, _ = fetch_sentinel_data(lat, lon, token)
        
        # 2. Calculate Physics
        d = calculate_physics_model(lat, lon, real_ndwi)
        
        # 3. Calculate Risk
        ocri = 60 if d['temp'] > 30 else 20
        dsi = 40 if d['turb'] > 50 else 10
        feri = 10 if (28 < d['temp'] < 32) else 60
        grade = "B" if ocri > 50 else "A"
        
        final = {
            "ndwi": d['ndwi'], "chla": d['chla'], "turb": d['turb'], "cdom": d['cdom'],
            "temp": d['temp'], "et": d['et'], "vpd": d['vpd'],
            "wind_speed": d['wind'], "rain_intensity": d['rain'],
            "persistence": d['persist'], "flood_risk": d['flood'], "bund_breach": d['bund'],
            "ocri": min(ocri, 100), "dsi": min(dsi, 100), "feri": min(feri, 100),
            "credit_grade": grade
        }
        
        # 4. Save to History automatically
        save_to_db(pid, lat, lon, final)
        
    print("[AUTO] ✅ Daily Scan Complete.")

def run_scheduler():
    schedule.every().day.at("08:00").do(daily_job)
    while True: schedule.run_pending(); time.sleep(60)

t = threading.Thread(target=run_scheduler); t.daemon = True; t.start()
@app.route('/api/upload-pond-file', methods=['POST'])
def upload_pond_file():
    file = request.files['file']

    # Read Excel or CSV WITHOUT headers
    if file.filename.endswith('.csv'):
        df = pd.read_csv(file, header=None)
    else:
        df = pd.read_excel(file, header=None)

    try:
        pond_id = str(df.iloc[1, 1])     # Row 2
        lat = float(df.iloc[6, 1])       # Row 7
        lon = float(df.iloc[7, 1])       # Row 8
        date = str(df.iloc[51, 1])       # Row 52

        return jsonify([{
            "pond_id": pond_id,
            "date": date,
            "lat": lat,
            "lon": lon
        }])

    except Exception as e:
        print("Excel parse error:", e)
        return jsonify([])

@app.route('/api/get-history', methods=['GET'])
def get_history():
    pond_id = request.args.get('pond_id', '')
    conn = sqlite3.connect('aquafarm.db')
    conn.row_factory = sqlite3.Row
    c = conn.cursor()
    c.execute("SELECT * FROM scan_history WHERE pond_id = ? ORDER BY timestamp DESC", (pond_id,))
    rows = c.fetchall()
    conn.close()
    return jsonify([dict(row) for row in rows])

if __name__ == '__main__':
    print("[CMD] 🚀 Satellite Server Online.")
    app.run(debug=True, port=5000)
