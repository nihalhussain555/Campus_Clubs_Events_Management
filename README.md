# 🎓 Campus Clubs & Events Management

**A centralized platform to manage campus clubs, organize events, engage students, and track club performance.**

Campus Clubs & Events Management is a web-based platform designed to simplify how colleges manage student clubs and campus activities. It provides a unified environment where students can discover clubs, participate in events, track achievements, and stay updated with campus activities.

The platform helps club administrators organize events, manage memberships, monitor performance, and improve student engagement.

---

## 🚀 Key Features

### 👥 User Management
- Secure user authentication and authorization.
- Role-based access for students, club administrators, and platform administrators.
- Student profile management.
- JWT-based authentication.

### 🏛️ Club Management
- Create and manage campus clubs.
- View club details, descriptions, and activities.
- Manage club memberships.
- Track club participation and engagement.

### 📅 Event Management
- Create, update, and manage campus events.
- Event registration and participation tracking.
- View upcoming and completed events.
- Manage event details and schedules.

### 🏆 Certificates & Achievements
- Manage participation certificates.
- Track student achievements.
- Maintain event participation records.

### 📊 Club Performance Analytics
- Visualize club performance.
- Monitor event participation.
- Track student engagement.
- Compare club activities through interactive charts.

### 🗺️ Interactive Campus Map
- Explore campus locations.
- Locate clubs, event venues, and important campus facilities.
- Visualize event locations on an interactive map.

### 🔔 Notifications
- Receive updates about events and club activities.
- Stay informed about registrations and announcements.

### 🤖 AI Chatbot
- Assist students with campus-related queries.
- Help users discover clubs and events.
- Provide quick platform information using Groq AI.

### 📱 Progressive Web App (PWA)
- Responsive experience across desktop and mobile.
- Installable web application.
- App-like user experience.

---

## 🛠️ Technology Stack

| Category | Technologies |
|---|---|
| Frontend | React.js, Vite |
| Styling | Tailwind CSS |
| Backend | Node.js, Express.js |
| Database | MongoDB Atlas |
| Authentication | JWT |
| AI Integration | Groq API |
| Analytics | Recharts |
| Maps | Leaflet, OpenStreetMap |
| Deployment | Vercel, Render |
| Version Control | Git, GitHub |

---

## 🏗️ System Architecture

```text
                STUDENTS / CLUB ADMINS
                          |
                          v
                 REACT FRONTEND
                    (Vite)
                          |
                    REST API
                          |
                          v
                NODE.JS + EXPRESS
                          |
             +------------+------------+
             |            |            |
             v            v            v
          MongoDB       JWT Auth     Groq AI
          Database      Security     Chatbot
             |
             v
       Clubs / Events /
       Users / Analytics
```

---

## 📂 Project Structure

```text
Campus_Clubs_Events_Management/
│
├── frontend/
│   ├── public/
│   ├── src/
│   │   ├── components/
│   │   ├── pages/
│   │   ├── hooks/
│   │   ├── services/
│   │   ├── context/
│   │   ├── assets/
│   │   └── App.jsx
│   └── package.json
│
├── backend/
│   ├── config/
│   ├── controllers/
│   ├── middleware/
│   ├── models/
│   ├── routes/
│   ├── services/
│   ├── utils/
│   ├── server.js
│   └── package.json
│
├── .gitignore
└── README.md
```

*The structure above describes the intended organization; adjust it to match the actual repository.*

---

## ⚙️ Installation & Setup

### 1. Clone the Repository

```bash
git clone https://github.com/nihalhussain555/Campus_Clubs_Events_Management.git

cd Campus_Clubs_Events_Management
```

### 2. Backend Setup

```bash
cd backend
npm install
```

Create a `.env` file inside the backend folder:

```env
PORT=5000
MONGO_URI=your_mongodb_connection_string
JWT_SECRET=your_jwt_secret
GROQ_API_KEY=your_groq_api_key
```

Start the backend:

```bash
npm run dev
```

### 3. Frontend Setup

Open another terminal:

```bash
cd frontend
npm install
```

Create a `.env` file:

```env
VITE_API_URL=http://localhost:5000
```

Start the frontend:

```bash
npm run dev
```

Open the local URL displayed by Vite.

*Note: Adjust environment variable names and npm scripts to match your implementation.*

---

## 🌐 Deployment

| Component | Platform |
|---|---|
| Frontend | Vercel |
| Backend | Render |
| Database | MongoDB Atlas |

---

## 🎯 Project Objectives

- Digitize campus club administration.
- Simplify event creation and registration.
- Improve student participation.
- Provide transparent club performance analytics.
- Centralize campus event information.
- Make campus activities more accessible through an interactive map.

---

## 🔮 Future Enhancements

- Advanced AI-powered event recommendations.
- Automated club performance reports.
- Real-time notifications.
- Advanced student engagement analytics.
- Event attendance verification.
- Improved mobile experience.
- AI-powered insights for club administrators.

---

## 👨‍💻 Developer

**Nihal Hussain**

- GitHub: [@nihalhussain555](https://github.com/nihalhussain555)
- LinkedIn: [Nihal Hussain](https://www.linkedin.com/in/nihal-hussain-555/)

---

## 📄 License

This project is developed for educational and campus management purposes.

---

⭐ If you find this project interesting, consider giving the repository a star!
