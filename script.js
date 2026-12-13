// ===== 0. FIREBASE IMPORTS =====
// CDN se module import: npm install ki zaroorat nahi
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js";
import {
  getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged,
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js";
import {
  getFirestore, collection, query, where, onSnapshot,
  addDoc, setDoc, doc, deleteDoc, getDoc, serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";

// Firebase config (Console se liya hua)
const firebaseConfig = {
  apiKey: "AIzaSyCzwukKhLdocy_D9AKvNFDwVFTfX0OGP-E",
  authDomain: "expense-tracker-28690.firebaseapp.com",
  projectId: "expense-tracker-28690",
  storageBucket: "expense-tracker-28690.firebasestorage.app",
  messagingSenderId: "1019716564268",
  appId: "1:1019716564268:web:28b96d0fa251d323a9e889",
  measurementId: "G-MK7H5D38ZF"
};
// Note: ye apiKey secret nahi hoti, public rehti hai. Asli security Firestore rules se aati hai.

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);       // login system
const db = getFirestore(app);    // database

// ===== 1. STATE =====
const CATEGORIES = {
  Food: "#ff8a3d", Travel: "#2f4bff", Shopping: "#e24ea0",
  Bills: "#12a06b", Health: "#8b5cf6", Other: "#8a94a6",
};

let expenses = [];            // ab data Firestore se aata hai, localStorage se nahi
let budget = 0;
let currentUser = null;       // login nahi hai to null
let unsubscribe = null;       // realtime listener band karne ke liye
let editingId = null;
let pieChart, barChart;
let usdRate = null;

// ===== 2. DOM HELPERS =====
const $ = (id) => document.getElementById(id);
const form = $("expenseForm");
const inr = (n) => "₹" + n.toLocaleString("en-IN", { maximumFractionDigits: 2 });

// ===== 3. AUTH (login / logout) =====
$("loginBtn").addEventListener("click", async () => {
  try {
    // Popup mein Google login. User ka naam, email aur uid milta hai
    await signInWithPopup(auth, new GoogleAuthProvider());
  } catch (err) {
    alert("Login failed: " + err.message);
  }
});
$("logoutBtn").addEventListener("click", () => signOut(auth));

// onAuthStateChanged: login ya logout hote hi apne aap chalta hai
onAuthStateChanged(auth, async (user) => {
  currentUser = user;

  if (!user) {
    // Logout state: data saaf, login screen dikhao
    if (unsubscribe) unsubscribe();
    expenses = [];
    $("loginBox").hidden = false;
    $("userBar").hidden = true;
    $("appContent").hidden = true;
    return;
  }

  $("loginBox").hidden = true;
  $("userBar").hidden = false;
  $("appContent").hidden = false;
  $("userName").textContent = user.displayName || user.email;

  // User ka profile save (naam + email), taaki Console mein pehchan sako. merge: purana budget na mite
  await setDoc(
    doc(db, "users", user.uid),
    { name: user.displayName, email: user.email, lastLogin: serverTimestamp() },
    { merge: true }
  );

  // Saved budget load
  const snap = await getDoc(doc(db, "users", user.uid));
  budget = (snap.exists() && snap.data().budget) || 0;
  $("budgetInput").value = budget || "";

  listenExpenses();
  render();
});

// ===== 4. DATABASE: expenses sunna (realtime) =====
function listenExpenses() {
  if (unsubscribe) unsubscribe();
  // where("userId" == mera uid): sirf apna data maango (rules bhi yahi force karte hain)
  const q = query(collection(db, "expenses"), where("userId", "==", currentUser.uid));
  // onSnapshot: data badalte hi apne aap chalta hai, refresh ki zaroorat nahi
  unsubscribe = onSnapshot(q, (snapshot) => {
    expenses = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
    render();
  });
}

// ===== 5. API: currency rate =====
async function loadRate() {
  try {
    const res = await fetch("https://api.frankfurter.dev/v1/latest?base=INR&symbols=USD");
    if (!res.ok) throw new Error("API error");
    const data = await res.json();
    usdRate = data.rates.USD;
  } catch (err) {
    console.warn("Rate not loaded:", err.message);
  }
  render();
}

// ===== 6. FILTERING =====
function getFiltered() {
  const text = $("search").value.trim().toLowerCase();
  const cat = $("filterCategory").value;
  const month = $("filterMonth").value;
  return expenses
    .filter((e) => e.title.toLowerCase().includes(text))
    .filter((e) => cat === "All" || e.category === cat)
    .filter((e) => !month || e.date.startsWith(month))
    .sort((a, b) => b.date.localeCompare(a.date));
}

// ===== 7. RENDER =====
function render() {
  const list = getFiltered();
  const total = list.reduce((sum, e) => sum + e.amount, 0);

  const ul = $("expenseList");
  ul.innerHTML = "";
  if (list.length === 0) {
    ul.innerHTML = '<li class="empty">No expenses yet. Add your first one.</li>';
  }
  list.forEach((e) => {
    const li = document.createElement("li");
    li.innerHTML = `
      <span class="dot" style="background:${CATEGORIES[e.category]}"></span>
      <div class="info"><b></b><small>${e.category} · ${e.date}</small></div>
      <span class="amt">${inr(e.amount)}</span>
      <button class="icon-btn" data-edit="${e.id}">Edit</button>
      <button class="icon-btn del" data-del="${e.id}">Delete</button>`;
    li.querySelector("b").textContent = e.title;   // textContent: XSS se bachav
    ul.appendChild(li);
  });

  $("totalSpent").textContent = inr(total);
  $("totalUsd").textContent = usdRate ? "≈ $" + (total * usdRate).toFixed(2) : "";

  const byCat = {};
  list.forEach((e) => (byCat[e.category] = (byCat[e.category] || 0) + e.amount));
  const top = Object.entries(byCat).sort((a, b) => b[1] - a[1])[0];
  $("topCategory").textContent = top ? top[0] : "-";

  renderBudget();
  renderCharts(byCat);
}

function renderBudget() {
  const thisMonth = new Date().toISOString().slice(0, 7);
  const spent = expenses.filter((e) => e.date.startsWith(thisMonth)).reduce((s, e) => s + e.amount, 0);
  const fill = $("budgetFill");
  if (!budget) {
    fill.style.width = "0";
    $("budgetText").textContent = "No budget set";
    return;
  }
  fill.style.width = Math.min((spent / budget) * 100, 100) + "%";
  fill.classList.toggle("over", spent > budget);
  $("budgetText").textContent = spent > budget
    ? `Over budget by ${inr(spent - budget)}`
    : `${inr(budget - spent)} left this month`;
}

function renderCharts(byCat) {
  if (typeof Chart === "undefined") return;       // Chart.js load na hua ho to crash na ho
  if (pieChart) pieChart.destroy();
  if (barChart) barChart.destroy();

  const labels = Object.keys(byCat);
  pieChart = new Chart($("pieChart"), {
    type: "doughnut",
    data: { labels, datasets: [{ data: Object.values(byCat), backgroundColor: labels.map((l) => CATEGORIES[l]), borderWidth: 0 }] },
    options: { cutout: "65%", plugins: { legend: { position: "bottom" } } },
  });

  const months = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date();
    d.setDate(1);
    d.setMonth(d.getMonth() - i);
    months.push(d.toISOString().slice(0, 7));
  }
  const monthTotals = months.map((m) =>
    expenses.filter((e) => e.date.startsWith(m)).reduce((s, e) => s + e.amount, 0)
  );
  barChart = new Chart($("barChart"), {
    type: "bar",
    data: { labels: months, datasets: [{ data: monthTotals, backgroundColor: "#2f4bff", borderRadius: 8 }] },
    options: { plugins: { legend: { display: false } } },
  });
}

// ===== 8. EVENTS: add / edit / delete (ab database mein) =====
form.addEventListener("submit", async (ev) => {
  ev.preventDefault();
  if (!currentUser) return;

  const data = {
    title: $("title").value.trim(),
    amount: Number($("amount").value),
    category: $("category").value,
    date: $("date").value,
    // Ye 3 fields Console mein pehchan ke liye: kiska expense hai
    userId: currentUser.uid,
    userName: currentUser.displayName || "",
    userEmail: currentUser.email,
  };

  try {
    if (editingId) {
      await setDoc(doc(db, "expenses", editingId), data, { merge: true });  // purana update
    } else {
      await addDoc(collection(db, "expenses"), { ...data, createdAt: serverTimestamp() }); // naya
    }
    stopEditing();
  } catch (err) {
    alert("Could not save: " + err.message);
  }
  // render() yahan nahi chahiye: onSnapshot khud UI update kar deta hai
});

$("expenseList").addEventListener("click", async (ev) => {
  const delId = ev.target.dataset.del;
  const editId = ev.target.dataset.edit;

  if (delId) {
    try { await deleteDoc(doc(db, "expenses", delId)); }
    catch (err) { alert("Could not delete: " + err.message); }
  }
  if (editId) {
    const e = expenses.find((x) => x.id === editId);   // id ab string hai, Number() nahi
    $("title").value = e.title;
    $("amount").value = e.amount;
    $("category").value = e.category;
    $("date").value = e.date;
    editingId = e.id;
    $("formTitle").textContent = "Edit expense";
    $("submitBtn").textContent = "Save changes";
    $("cancelEdit").hidden = false;
    $("title").focus();
  }
});

function stopEditing() {
  editingId = null;
  form.reset();
  $("date").value = new Date().toISOString().slice(0, 10);
  $("formTitle").textContent = "Add expense";
  $("submitBtn").textContent = "Add expense";
  $("cancelEdit").hidden = true;
}
$("cancelEdit").addEventListener("click", stopEditing);

["search", "filterCategory", "filterMonth"].forEach((id) => $(id).addEventListener("input", render));

$("budgetInput").addEventListener("change", async (ev) => {
  budget = Number(ev.target.value) || 0;
  if (currentUser) await setDoc(doc(db, "users", currentUser.uid), { budget }, { merge: true });
  render();
});

// ===== 9. INIT =====
Object.keys(CATEGORIES).forEach((c) => {
  $("filterCategory").insertAdjacentHTML("beforeend", `<option>${c}</option>`);
});
$("date").value = new Date().toISOString().slice(0, 10);
loadRate();