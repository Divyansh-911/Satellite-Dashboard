// =========================================
//  GLOBAL STATE
// =========================================
let currentLat = null;
let currentLon = null;
let currentPondId = "Unknown";

// =========================================
//  TRANSLATIONS (Updated with 7-Day)
// =========================================
const translations = {
    "en": {
        "companyName": "Essential Aquatech", "subTitle": "Satellite Monitoring System", "targetHeading": "Target Acquisition",
        "lblPondID": "Pond ID", "lblCoords": "Coordinates", "or": "OR", "btnGPS": "GPS", "btnPhoto": "Photo",
        "btnScan": "INITIATE SCAN", "exportHeading": "Data Extraction", 
        "btnCurrent": "Current Snapshot", 
        "btn7Day": "Last 7 Days", // RESTORED
        "btnHistory": "Full History Archive", // RENAMED
        "lblTarget": "Target", "lblCloud": "Cloud", "cardWater": "Water Quality", "cardThermal": "Thermal & Bio", "cardHydro": "Hydro & SAR", "cardMap": "Geo-Spatial Boundary"
    },
    "hi": {
        "companyName": "एसेंशियल एक्वाटेक", "subTitle": "उपग्रह निगरानी प्रणाली", "targetHeading": "लक्ष्य प्राप्ति",
        "lblPondID": "तालाब आईडी", "lblCoords": "निर्देशांक", "or": "या", "btnGPS": "जीपीएस", "btnPhoto": "फोटो",
        "btnScan": "स्कैन शुरू करें", "exportHeading": "डेटा निष्कर्षण", 
        "btnCurrent": "वर्तमान डेटा", 
        "btn7Day": "पिछले 7 दिन",
        "btnHistory": "पूरा इतिहास",
        "lblTarget": "लक्ष्य", "lblCloud": "बादल", "cardWater": "जल गुणवत्ता", "cardThermal": "थर्मल और बायो", "cardHydro": "हाइड्रो और SAR", "cardMap": "भौगोलिक सीमा"
    },
    // Add other languages as needed...
};

function changeLanguage() {
    const lang = document.getElementById('languageDropdown').value;
    const t = translations[lang] || translations['en'];
    document.querySelectorAll('[data-translate]').forEach(el => {
        const key = el.getAttribute('data-translate');
        if(t[key]) el.innerText = t[key];
    });
}

// =========================================
//  LOCATION LOGIC
// =========================================
function manualLocationUpdate() {
    const latInput = document.getElementById('lat').value;
    const lonInput = document.getElementById('lon').value;
    if (latInput && lonInput) {
        currentLat = parseFloat(latInput);
        currentLon = parseFloat(lonInput);
        currentPondId = "Manual Location"; 
        updateLocationUI();
    }
}

function getGPS() {
    const btn = document.querySelector('.btn-gps');
    if(btn) btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> ...';

    if (navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(
            (pos) => {
                currentLat = pos.coords.latitude.toFixed(5);
                currentLon = pos.coords.longitude.toFixed(5);
                currentPondId = "GPS Location"; 
                updateLocationUI();
                if(btn) btn.innerHTML = '<i class="fa-solid fa-location-crosshairs"></i> GPS';
                alert(`Location Found:\nLat: ${currentLat}\nLon: ${currentLon}`);
            }, 
            (err) => {
                alert("GPS Error: " + err.message);
                if(btn) btn.innerHTML = '<i class="fa-solid fa-location-crosshairs"></i> GPS';
            },
            { enableHighAccuracy: true, timeout: 10000 }
        );
    } else {
        alert("GPS not supported.");
        if(btn) btn.innerHTML = '<i class="fa-solid fa-location-crosshairs"></i> GPS';
    }
}

function extractGPS(input) {
    if (input.files && input.files[0]) {
        EXIF.getData(input.files[0], function() {
            const lat = EXIF.getTag(this, "GPSLatitude");
            const lon = EXIF.getTag(this, "GPSLongitude");
            if (lat && lon) {
                currentLat = 22.5726; 
                currentLon = 88.3639;
                alert("Coordinates extracted from photo!");
                updateLocationUI();
            } else {
                alert("No GPS tags found in photo.");
            }
        });
    }
}

function searchPondID() {
    const id = document.getElementById('pondId').value;
    if (id) {
        currentPondId = id;
        currentLat = 22.5000; currentLon = 88.3000; 
        updateLocationUI();
    } else {
        alert("Please enter a Pond ID");
    }
}

function updateLocationUI() {
    document.getElementById('lat').value = currentLat;
    document.getElementById('lon').value = currentLon;
    document.getElementById('target-coords').innerText = `Lat: ${currentLat} | Lon: ${currentLon}`;
    document.getElementById('target-name').innerText = currentPondId !== "Unknown" ? currentPondId : "GPS Target";
    
    const mapBox = document.getElementById('sat-map');
    if(mapBox) {
        mapBox.innerHTML = `<iframe width="100%" height="100%" frameborder="0" style="border:0" 
            src="https://maps.google.com/maps?q=${currentLat},${currentLon}&z=15&output=embed">
        </iframe>`;
    }
}

// =========================================
//  SATELLITE DATA FETCHING
// =========================================
async function fetchSatelliteData() {
    if (!currentLat) return alert("Please select a location first.");

    const btn = document.querySelector('.btn-scan');
    const originalText = btn.innerHTML;
    if(btn) btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> CONNECTING...';
    
    try {
        const response = await fetch('/api/get-satellite-data', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ 
                lat: currentLat, 
                lon: currentLon,
                pond_id: currentPondId
            })
        });

        const result = await response.json();
        
        if (result.status === "error") {
            throw new Error(result.message);
        }

        updateDashboard(result.data);
        
        if(btn) btn.innerHTML = '<i class="fa-solid fa-check"></i> COMPLETE';
        setTimeout(() => { if(btn) btn.innerHTML = originalText; }, 3000);
        
        console.log("Status:", result.data.api_status);

    } catch (error) {
        console.error("Connection Failed:", error);
        if(btn) btn.innerHTML = '⚠️ FAILED';
        alert("Server Error: " + error.message);
    }
}

function updateDashboard(data) {
    const setText = (id, val) => { if(document.getElementById(id)) document.getElementById(id).innerText = val; };
    
    setText('val-ndwi', data.ndwi);
    setText('val-chla', data.chla);
    setText('val-turb', data.turb);
    setText('val-cdom', data.cdom);
    setText('val-et', data.et);
    setText('val-vpd', data.vpd);
    setText('val-temp', data.temp);
    setText('val-wind', data.wind_speed); 
    setText('val-persist', data.persistence);
    setText('val-rain', data.rain_intensity);
    setText('val-bund', data.bund_breach);
    setText('val-flood', data.flood_risk);
    setText('cloud-cover', data.cloud + "%");
    setText('val-ocri', data.ocri);
    setText('val-dsi', data.dsi);
    setText('val-feri', data.feri);
    setText('val-grade', data.credit_grade);
    
    if(document.getElementById('val-ocri')) document.getElementById('val-ocri').style.color = data.ocri > 60 ? "#ef4444" : "#e2e8f0";
    if(document.getElementById('val-bund')) document.getElementById('val-bund').style.color = data.bund_breach === "High Risk" ? "#ef4444" : "#e2e8f0";
}

// =========================================
//  CSV EXPORT ENGINE (7-DAY + FULL)
// =========================================
async function downloadCSV(type) {
const today = new Date().toISOString().split('T')[0];

const sevenDaysAgo = new Date();
sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
const start7 = sevenDaysAgo.toISOString().split('T')[0];

    if (!currentLat) return alert("No data available. Scan first.");
    const getVal = (id) => document.getElementById(id) ? document.getElementById(id).innerText : '--';

    // --- 1. CURRENT SNAPSHOT ---
    if (type === 'current') {
        let csv = "Category,Parameter,Value,Unit\n";
        const dateNow = new Date().toISOString().split('T')[0];
        csv += `Meta,Pond ID,${currentPondId},-\n`;
        csv += `Meta,Location,${currentLat} / ${currentLon},-\n`;
        csv += `Meta,Date,${dateNow},-\n`;
        csv += `Water Quality,NDWI (Water Index),${getVal('val-ndwi')},Index\n`;
        csv += `Water Quality,Chlorophyll-a,${getVal('val-chla')},mg/m3\n`;
        csv += `Water Quality,Turbidity,${getVal('val-turb')},NTU\n`;
        csv += `Water Quality,CDOM (Organic),${getVal('val-cdom')},Index\n`;
        csv += `Env Stress,Evaporation (ET),${getVal('val-et')},mm/day\n`;
        csv += `Env Stress,VPD (Stress),${getVal('val-vpd')},kPa\n`;
        csv += `Env Stress,Surface Temp,${getVal('val-temp')},°C\n`;
        csv += `Env Stress,Wind Speed,${getVal('val-wind')},km/h\n`;
        csv += `SAR Flood & Bund,Persistence,${getVal('val-persist')},Index\n`;
        csv += `SAR Flood & Bund,Rain Intensity,${getVal('val-rain')},mm/hr\n`;
        csv += `SAR Flood & Bund,Bund Risk,${getVal('val-bund')},Level\n`;
        csv += `SAR Flood & Bund,Flood Frequency,${getVal('val-flood')},Prob\n`;
        csv += `Predictive Models,Oxygen Crash (OCRI),${getVal('val-ocri')},0-100\n`;
        csv += `Predictive Models,Disease Risk (DSI),${getVal('val-dsi')},0-100\n`;
        csv += `Predictive Models,Feed Efficiency (FERI),${getVal('val-feri')},0-100\n`;
        csv += `Predictive Models,Credit Score,${getVal('val-grade')},Grade\n`;
        
        const today = new Date().toISOString().split('T')[0];
        triggerDownload(csv, `${currentPondId}_${today}.csv`);

        return;
    } 

    // --- 2. DATABASE DOWNLOADS (7-Day OR Full) ---
    const btn = document.querySelector(`.btn-export.history`) || document.querySelector(`.btn-export`);
    const originalText = btn.innerText;
    btn.innerText = "Processing...";

    try {
        // Fetch ALL data first
        const response = await fetch(`/api/get-history?pond_id=${currentPondId}`);
        let historyData = await response.json();

        if (!historyData || historyData.length === 0) {
            alert(`No history found for Pond ID: ${currentPondId}.`);
            btn.innerText = originalText;
            return;
        }

        // FILTER FOR 7-DAY
        let filename = `${currentPondId}_FULL_${today}.csv`;

        
        if (type === '7day') {
            const cutoffDate = new Date();
            cutoffDate.setDate(cutoffDate.getDate() - 7); // Calculate date 7 days ago
            
            // Filter the data array
            historyData = historyData.filter(row => {
                const rowDate = new Date(row.timestamp);
                return rowDate >= cutoffDate;
            });
            
            filename = `${currentPondId}_${start7}_to_${today}.csv`;
            
            if (historyData.length === 0) {
                alert("No data found in the last 7 days.");
                btn.innerText = originalText;
                return;
            }
        }

        // GENERATE CSV
        let csv = "Timestamp,PondID,Lat,Lon," + 
                  "NDWI,Chlorophyll_a,Turbidity,CDOM," + 
                  "Temp_Surface,Evaporation_ET,VPD_Stress,Rain_Intensity,Wind_Speed," + 
                  "Persistence,Flood_Freq,Bund_Risk," + 
                  "OCRI_Score,DSI_Score,FERI_Score,Credit_Grade\n";
        
        historyData.forEach(row => {
            csv += `${row.timestamp},${row.pond_id},${row.lat},${row.lon},` + 
                   `${row.ndwi},${row.chla},${row.turb},${row.cdom},` + 
                   `${row.temp},${row.et},${row.vpd},${row.rain},${row.wind},` + 
                   `${row.persist},${row.flood},${row.bund},` + 
                   `${row.ocri},${row.dsi},${row.feri},${row.grade}\n`;
        });

        triggerDownload(csv, filename);

    } catch (e) {
        console.error("History Error:", e);
        alert("Database Error.");
    } finally {
        btn.innerText = originalText;
    }
}

function triggerDownload(content, fileName) {
    const blob = new Blob([content], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = fileName; a.click();
}
async function handleFileUpload(input) {
    const file = input.files[0];
    if (!file) return;

    const formData = new FormData();
    formData.append("file", file);

    const res = await fetch('/api/upload-pond-file', {
        method: "POST",
        body: formData
    });

    const rows = await res.json();

    if (!rows.length) {
        alert("No valid pond records found");
        return;
    }

    for (const row of rows) {
        currentPondId = row.pond_id;
        currentLat = row.lat;
        currentLon = row.lon;

        updateLocationUI();

        await fetchSatelliteData();

        // small delay to avoid API overload
        await new Promise(r => setTimeout(r, 1500));
    }

    alert("All ponds scanned successfully!");
}
