  window.addEventListener('load', () => {
    const loader = document.getElementById('loader');
    setTimeout(() => loader.classList.add('done'), 900);
  });

  const glow = document.getElementById('cursorGlow');
  if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
    document.addEventListener('mousemove', (e) => {
      glow.style.opacity = '1';
      glow.style.left = e.clientX + 'px';
      glow.style.top = e.clientY + 'px';
    });
    document.addEventListener('mouseleave', () => glow.style.opacity = '0');
  }

  const revealEls = document.querySelectorAll('.reveal');
  const io = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        entry.target.classList.add('in');
        io.unobserve(entry.target);
      }
    });
  }, { threshold: 0.15, rootMargin: '0px 0px -60px 0px' });
  revealEls.forEach(el => io.observe(el));

  const heroGrid = document.getElementById('heroGrid');
  window.addEventListener('scroll', () => {
    const y = window.scrollY;
    if (y < window.innerHeight) {
      heroGrid.style.transform = `translateY(${y * 0.08}px)`;
    }
  }, { passive: true });

  // Contact form — sends to the Cloudflare Worker, which emails you via Resend
  // ⚠️ Update this to your deployed Worker URL after `wrangler deploy`
  const API_BASE = "https://aveline-rose-booking.YOUR-SUBDOMAIN.workers.dev";

  const contactForm = document.getElementById('contactForm');
  if (contactForm) {
    contactForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const submitBtn = document.getElementById('contactSubmitBtn');
      const status = document.getElementById('contactStatus');
      status.style.display = 'none';
      submitBtn.disabled = true;
      submitBtn.textContent = 'Sending…';

      try {
        const res = await fetch(`${API_BASE}/api/contact`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            first_name: document.getElementById('fname').value,
            last_name: document.getElementById('lname').value,
            email: document.getElementById('email').value,
            date: document.getElementById('date').value,
            occasion: document.getElementById('occasion').value,
            message: document.getElementById('msg').value,
            website: document.getElementById('website').value, // honeypot
          }),
        });
        const data = await res.json();

        if (res.ok) {
          submitBtn.textContent = 'Sent — thank you';
          contactForm.reset();
        } else {
          throw new Error(data.error || 'Something went wrong');
        }
      } catch (err) {
        status.textContent = "Couldn't send your enquiry — please try again, or email hello@avelinerose.com directly.";
        status.style.display = 'block';
        submitBtn.disabled = false;
        submitBtn.textContent = 'Send enquiry';
      }
    });
  }

  // Live services list — pulls from the database so services added via
  // admin.html show up here automatically. Falls back to the static HTML
  // rows already in the page if the API can't be reached.
  const serviceList = document.getElementById('serviceList');
  if (serviceList) {
    fetch(`${API_BASE}/api/services`)
      .then(res => res.json())
      .then(services => {
        if (!Array.isArray(services) || !services.length) return;
        serviceList.innerHTML = services.map((s, i) => `
          <div class="service-row reveal in">
            <span class="num">${String(i + 1).padStart(2, '0')}</span>
            <div>
              <h3>${s.name}</h3>
              <div class="desc">${s.description || ''}</div>
            </div>
            <span class="price">From $${Math.round(s.price_cents / 100)}</span>
          </div>
        `).join('');
      })
      .catch(() => {
        // API unreachable — leave the static fallback rows already in the HTML
      });
  }
