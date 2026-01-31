const express = require('express');
const app = express();
const port = 3000;

// Parse JSON request bodies (must be before route definitions)
app.use(express.json());

// POST /api/transform - accepts JSON, returns transformed response
app.post('/api/transform', (req, res) => {
  const { firstName, lastName } = req.body;

  if (!firstName || !lastName) {
    return res.status(400).json({
      success: false,
      error: 'Missing required fields: firstName, lastName'
    });
  }

  const transformed = {
    fullName: `${firstName} ${lastName}`,
    initials: `${firstName[0]}${lastName[0]}`.toUpperCase(),
    createdAt: new Date().toISOString()
  };

  res.status(201).json({
    success: true,
    data: transformed
  });
});

app.listen(port, () => {
  console.log(`Server running at http://localhost:${port}`);
});
