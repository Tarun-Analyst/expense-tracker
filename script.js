// ===== 1. STATE: poora data ek array mein rakhte hain =====
const CATEGORIES = {
  Food: "#ff8a3d", Travel: "#2f4bff", Shopping: "#e24ea0",
  Bills: "#12a06b", Health: "#8b5cf6", Other: "#8a94a6",
};

// localStorage sirf string store karta hai, isliye JSON.parse se wapas array banate hain
let expenses = JSON.parse(localStorage.getItem("expenses")) || [];
let budget = Number(localStorage.getItem("budget")) || 0;
let editingId = null;          // null = naya expense, warna edit mode
let pieChart, barChart;        // chart objects, taaki purana destroy kar sakein
let usdRate = null;            // API se aayega

// ===== 2. DOM ELEMENTS: ek baar pakad lo, baar-baar use karo =====
const $ = (id) => document.getElementById(id);   // chhota helper function
const form = $("expenseForm");

// ===== 3. HELPERS =====
const inr = (n) => "₹" + n.toLocaleString("en-IN", { maximumFractionDigits: 2 });

function save() {
  // Har change ke baad data browser mein save -> refresh par bhi data rahega
  localStorage.setItem("expenses", JSON.stringify(expenses));
  localStorage.setItem("budget", budget);
}

// ===== 4. API: currency conversion (fetch + async/await + error handling) =====
async function loadRate() {
  try {
    const res = await fetch("https://api.frankfurter.dev/v1/latest?base=INR&symbols=USD");
    if (!res.ok) throw new Error("API error");   // 404/500 par manually error throw
    const data = await res.json();
    usdRate = data.rates.USD;
  } catch (err) {
    // API fail ho to app crash na ho; bas USD line hide ho jayegi
    console.warn("Rate not loaded:", err.message);
  }
  render();
}

// ===== 5. FILTERING: search + category + month teeno ek saath =====
function getFiltered() {
  const text = $("search").value.trim().toLowerCase();
  const cat = $("filterCategory").value;
  const month = $("filterMonth").value;          // format: "2026-12"
  return expenses
    .filter((e) => e.title.toLowerCase().includes(text))
    .filter((e) => cat === "All" || e.category === cat)
    .filter((e) => !month || e.date.startsWith(month))
    .sort((a, b) => b.date.localeCompare(a.date)); // newest pehle
}

// ===== 6. RENDER: data se UI banana (DOM manipulation) =====
function render() {
  const list = getFiltered();
  const total = list.reduce((sum, e) => sum + e.amount, 0); // reduce = array ko ek value mein badlo

  // --- list ---
  const ul = $("expenseList");
  ul.innerHTML = "";                             // pehle purana saaf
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
    // textContent use kiya (innerHTML nahi) -> user ka likha text HTML nahi banta (XSS se bachav)
    li.querySelector("b").textContent = e.title;
    ul.appendChild(li);
  });

  // --- summary ---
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
  // Budget hamesha current month ke kharche se compare hota hai
  const thisMonth = new Date().toISOString().slice(0, 7);
  const spent = expenses.filter((e) => e.date.startsWith(thisMonth)).reduce((s, e) => s + e.amount, 0);
  const fill = $("budgetFill");
  if (!budget) {
    fill.style.width = "0";
    $("budgetText").textContent = "No budget set";
    return;
  }
  const pct = Math.min((spent / budget) * 100, 100);
  fill.style.width = pct + "%";
  fill.classList.toggle("over", spent > budget);  // budget cross -> red
  $("budgetText").textContent = spent > budget
    ? `Over budget by ${inr(spent - budget)}`
    : `${inr(budget - spent)} left this month`;
}

function renderCharts(byCat) {
  // Chart.js: naya chart banane se pehle purana destroy karna zaroori hai, warna overlap hota hai
  if (pieChart) pieChart.destroy();
  if (barChart) barChart.destroy();

  const labels = Object.keys(byCat);
  pieChart = new Chart($("pieChart"), {
    type: "doughnut",
    data: {
      labels,
      datasets: [{ data: Object.values(byCat), backgroundColor: labels.map((l) => CATEGORIES[l]), borderWidth: 0 }],
    },
    options: { cutout: "65%", plugins: { legend: { position: "bottom" } } },
  });

  // Last 6 months ka total nikalo
  const months = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date();
    d.setDate(1);                                // 1 tareekh set, warna 31 tareekh par month skip ho sakta hai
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

// ===== 7. EVENTS: user ke actions sunna =====
form.addEventListener("submit", (ev) => {
  ev.preventDefault();                            // page reload roko (form ka default behaviour)
  const item = {
    id: editingId || Date.now(),                  // Date.now() = unique id
    title: $("title").value.trim(),
    amount: Number($("amount").value),
    category: $("category").value,
    date: $("date").value,
  };
  if (editingId) {
    expenses = expenses.map((e) => (e.id === editingId ? item : e)); // map = ek item replace
  } else {
    expenses.push(item);
  }
  stopEditing();
  save();
  render();
});

// Event delegation: har button par listener lagane ki jagah parent (ul) par ek hi listener
$("expenseList").addEventListener("click", (ev) => {
  const delId = ev.target.dataset.del;
  const editId = ev.target.dataset.edit;
  if (delId) {
    expenses = expenses.filter((e) => e.id !== Number(delId)); // filter = us item ko hata do
    save();
    render();
  }
  if (editId) {
    const e = expenses.find((x) => x.id === Number(editId));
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

["search", "filterCategory", "filterMonth"].forEach((id) =>
  $(id).addEventListener("input", render)
);

$("budgetInput").addEventListener("change", (ev) => {
  budget = Number(ev.target.value) || 0;
  save();
  render();
});

// ===== 8. INIT: page khulte hi chalne wala code =====
Object.keys(CATEGORIES).forEach((c) => {
  $("filterCategory").insertAdjacentHTML("beforeend", `<option>${c}</option>`);
});
$("budgetInput").value = budget || "";
$("date").value = new Date().toISOString().slice(0, 10);
render();      // pehle bina rate ke dikhao
loadRate();    // phir API se rate laao aur dobara render
