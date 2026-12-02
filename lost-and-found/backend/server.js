
const express = require('express')
const mongoose = require('mongoose')
const cors = require('cors')
const dotenv = require('dotenv')
const bcrypt = require('bcryptjs')
const jwt = require('jsonwebtoken')
const multer = require('multer')
const path = require('path')
const fs = require('fs')
const { OAuth2Client } = require('google-auth-library')

dotenv.config()

const googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID)
const app = express()

// ================= BASIC CONFIGURATION =================

app.use(cors({ origin: 'http://localhost:5173' }))
app.use(express.json())

// ================= IMAGE UPLOAD CONFIGURATION =================

const uploadDir = path.join(__dirname, 'uploads')

if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true })
}

app.use('/uploads', express.static(uploadDir))

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => {
    const extension = path.extname(file.originalname).toLowerCase()
    const uniqueName = `${Date.now()}-${Math.round(Math.random() * 1e9)}${extension}`
    cb(null, uniqueName)
  }
})

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp']

    if (allowedTypes.includes(file.mimetype)) {
      cb(null, true)
    } else {
      cb(new Error('Only JPG, PNG and WEBP images are allowed'))
    }
  }
})

function deleteImage(imageUrl) {
  if (!imageUrl) return

  const filename = path.basename(imageUrl)
  const imagePath = path.join(uploadDir, filename)

  if (fs.existsSync(imagePath)) {
    fs.unlinkSync(imagePath)
  }
}

// ================= DATABASE MODELS =================

const userSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    trim: true
  },
  email: {
    type: String,
    required: true,
    unique: true,
    lowercase: true
  },
  password: {
    type: String,
    default: null
  },
  googleId: {
    type: String,
    default: null
  },
  role: {
    type: String,
    enum: ['student', 'admin'],
    default: 'student'
  }
}, { timestamps: true })

const itemSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    trim: true
  },
  category: {
    type: String,
    required: true
  },
  type: {
    type: String,
    enum: ['Lost', 'Found'],
    required: true
  },
  location: {
    type: String,
    required: true
  },
  date: {
    type: Date,
    required: true
  },
  description: {
    type: String,
    required: true
  },
  image: {
    type: String,
    default: ''
  },
  status: {
    type: String,
    enum: ['Open', 'Claimed', 'Resolved'],
    default: 'Open'
  },
  owner: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  }
}, { timestamps: true })

// ================= CLAIM MODEL =================

const claimSchema = new mongoose.Schema({
  item: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Item',
    required: true
  },
  claimant: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  message: {
    type: String,
    required: true,
    trim: true
  },
  status: {
    type: String,
    enum: ['Pending', 'Approved', 'Rejected', 'Completed'],
    default: 'Pending'
  },
  reviewedAt: {
    type: Date,
    default: null
  },
  completedAt: {
    type: Date,
    default: null
  }
}, { timestamps: true })

const User = mongoose.model('User', userSchema)
const Item = mongoose.model('Item', itemSchema)
const Claim = mongoose.model('Claim', claimSchema)

// ================= AUTHENTICATION =================

function authenticateToken(req, res, next) {
  const authHeader = req.headers.authorization
  const token = authHeader && authHeader.split(' ')[1]

  if (!token) {
    return res.status(401).json({
      message: 'Authentication required'
    })
  }

  try {
    req.user = jwt.verify(token, process.env.JWT_SECRET)
    next()
  } catch {
    return res.status(403).json({
      message: 'Invalid or expired token'
    })
  }
}

// ================= BASIC ROUTE =================

app.get('/', (req, res) => {
  res.json({
    success: true,
    message: 'Findora API is running',
    database: mongoose.connection.readyState === 1
      ? 'Connected'
      : 'Disconnected'
  })
})

// ================= REGISTER =================

app.post('/api/auth/register', async (req, res) => {
  try {
    const { name, email, password } = req.body

    if (!name || !email || !password) {
      return res.status(400).json({
        message: 'All fields are required'
      })
    }

    if (password.length < 8) {
      return res.status(400).json({
        message: 'Password must be at least 8 characters'
      })
    }

    const normalizedEmail = email.toLowerCase().trim()

    const existingUser = await User.findOne({
      email: normalizedEmail
    })

    if (existingUser) {
      return res.status(409).json({
        message: 'Email is already registered'
      })
    }

    const hashedPassword = await bcrypt.hash(password, 12)

    const user = await User.create({
      name,
      email: normalizedEmail,
      password: hashedPassword
    })

    res.status(201).json({
      message: 'Registration successful',
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role
      }
    })
  } catch (error) {
    console.error('Registration error:', error)

    res.status(500).json({
      message: 'Registration failed'
    })
  }
})

// ================= LOGIN =================

app.post('/api/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body

    if (!email || !password) {
      return res.status(400).json({
        message: 'Email and password are required'
      })
    }

    const user = await User.findOne({
      email: email.toLowerCase().trim()
    })

    if (!user || !user.password ||
      !(await bcrypt.compare(password, user.password))) {
      return res.status(401).json({
        message: 'Invalid email or password'
      })
    }

    const token = jwt.sign(
      { id: user._id, role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: '1d' }
    )

    res.json({
      message: 'Login successful',
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role
      }
    })
  } catch (error) {
    console.error('Login error:', error)

    res.status(500).json({
      message: 'Login failed'
    })
  }
})

// ================= GOOGLE LOGIN =================

app.post('/api/auth/google', async (req, res) => {
  try {
    const { credential } = req.body

    if (!credential) {
      return res.status(400).json({
        message: 'Google credential is required'
      })
    }

    if (!process.env.GOOGLE_CLIENT_ID) {
      return res.status(500).json({
        message: 'Google sign-in is not configured'
      })
    }

    const ticket = await googleClient.verifyIdToken({
      idToken: credential,
      audience: process.env.GOOGLE_CLIENT_ID
    })

    const payload = ticket.getPayload()

    if (!payload || payload.email_verified !== true || !payload.email) {
      return res.status(401).json({
        message: 'Google account email is not verified'
      })
    }

    const email = payload.email.toLowerCase().trim()

    if (!email.endsWith('@rvu.edu.in')) {
      return res.status(403).json({
        message: 'Please use your @rvu.edu.in account'
      })
    }

    if (payload.hd && payload.hd.toLowerCase() !== 'rvu.edu.in') {
      return res.status(403).json({
        message: 'This Google account is not part of RV University'
      })
    }

    let user = await User.findOne({ email })

    if (user) {
      if (user.googleId && user.googleId !== payload.sub) {
        return res.status(403).json({
          message: 'This account is linked to a different Google identity'
        })
      }

      if (!user.googleId) {
        user.googleId = payload.sub
        await user.save()
      }
    } else {
      user = await User.create({
        name: payload.name || email.split('@')[0],
        email,
        googleId: payload.sub,
        role: 'student'
      })
    }

    const token = jwt.sign(
      { id: user._id, role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: '1d' }
    )

    res.json({
      message: 'Google login successful',
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role
      }
    })
  } catch (error) {
    console.error('Google login error:', error.message)

    res.status(401).json({
      message: 'Google sign-in failed. Please try again.'
    })
  }
})

// ================= USER PROFILE =================

app.get('/api/auth/me', authenticateToken, async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select('-password')

    if (!user) {
      return res.status(404).json({
        message: 'User not found'
      })
    }

    res.json(user)
  } catch (error) {
    res.status(500).json({
      message: 'Could not fetch profile'
    })
  }
})

// ================= GET ALL OPEN ITEMS =================

app.get('/api/items', async (req, res) => {
  try {
    const {
      type,
      category,
      search,
      page = 1,
      limit = 12
    } = req.query

    const filter = { status: 'Open' }

    if (type) filter.type = type
    if (category) filter.category = category

    if (search) {
      filter.$or = [
        { name: { $regex: search, $options: 'i' } },
        { description: { $regex: search, $options: 'i' } },
        { location: { $regex: search, $options: 'i' } }
      ]
    }

    const items = await Item.find(filter)
      .populate('owner', 'name')
      .sort({ createdAt: -1 })
      .skip((Number(page) - 1) * Number(limit))
      .limit(Number(limit))

    const total = await Item.countDocuments(filter)

    res.json({
      items,
      total,
      page: Number(page),
      totalPages: Math.ceil(total / Number(limit))
    })
  } catch (error) {
    console.error('Fetch items error:', error)

    res.status(500).json({
      message: 'Could not fetch items'
    })
  }
})

// ================= GET MY REPORTS =================

app.get('/api/items/mine', authenticateToken, async (req, res) => {
  try {
    const items = await Item.find({
      owner: req.user.id
    })
      .populate('owner', 'name')
      .sort({ createdAt: -1 })

    res.json({
      success: true,
      items
    })
  } catch (error) {
    console.error('My reports error:', error)

    res.status(500).json({
      message: 'Could not fetch your reports'
    })
  }
})

// ================= CREATE ITEM =================

app.post(
  '/api/items',
  authenticateToken,
  upload.single('image'),
  async (req, res) => {
    try {
      const {
        name,
        category,
        type,
        location,
        date,
        description
      } = req.body

      if (!name || !category || !type || !location || !date || !description) {
        if (req.file) deleteImage(`/uploads/${req.file.filename}`)

        return res.status(400).json({
          message: 'Please complete all fields'
        })
      }

      if (!['Lost', 'Found'].includes(type)) {
        if (req.file) deleteImage(`/uploads/${req.file.filename}`)

        return res.status(400).json({
          message: 'Invalid item type'
        })
      }

      const item = await Item.create({
        name,
        category,
        type,
        location,
        date,
        description,
        image: req.file ? `/uploads/${req.file.filename}` : '',
        owner: req.user.id
      })

      res.status(201).json({
        message: 'Item reported successfully',
        item
      })
    } catch (error) {
      if (req.file) deleteImage(`/uploads/${req.file.filename}`)

      console.error('Create item error:', error)

      res.status(500).json({
        message: 'Could not create item'
      })
    }
  }
)

// ================= UPDATE ITEM =================

app.patch(
  '/api/items/:id',
  authenticateToken,
  upload.single('image'),
  async (req, res) => {
    try {
      const item = await Item.findOne({
        _id: req.params.id,
        owner: req.user.id
      })

      if (!item) {
        if (req.file) deleteImage(`/uploads/${req.file.filename}`)

        return res.status(404).json({
          message: 'Item not found or not yours'
        })
      }

      if (item.status !== 'Open') {
        if (req.file) deleteImage(`/uploads/${req.file.filename}`)

        return res.status(400).json({
          message: 'Only open items can be edited'
        })
      }

      const allowedFields = [
        'name',
        'category',
        'type',
        'location',
        'date',
        'description'
      ]

      allowedFields.forEach(field => {
        if (req.body[field] !== undefined) {
          item[field] = req.body[field]
        }
      })

      if (req.file) {
        deleteImage(item.image)
        item.image = `/uploads/${req.file.filename}`
      }

      await item.save()

      res.json({
        message: 'Item updated successfully',
        item
      })
    } catch (error) {
      if (req.file) deleteImage(`/uploads/${req.file.filename}`)

      console.error('Update item error:', error)

      res.status(500).json({
        message: 'Could not update item'
      })
    }
  }
)

// ================= DELETE ITEM =================

app.delete('/api/items/:id', authenticateToken, async (req, res) => {
  try {
    const item = await Item.findOne({
      _id: req.params.id,
      owner: req.user.id
    })

    if (!item) {
      return res.status(404).json({
        message: 'Item not found or not yours'
      })
    }

    if (item.status === 'Claimed') {
      return res.status(400).json({
        message: 'A claimed item cannot be deleted'
      })
    }

    await Claim.deleteMany({ item: item._id })
    await item.deleteOne()

    deleteImage(item.image)

    res.json({
      message: 'Item deleted successfully'
    })
  } catch (error) {
    console.error('Delete item error:', error)

    res.status(500).json({
      message: 'Could not delete item'
    })
  }
})

// ================= SUBMIT A CLAIM =================

app.post('/api/items/:id/claims', authenticateToken, async (req, res) => {
  try {
    const { message } = req.body

    if (!message || !message.trim()) {
      return res.status(400).json({
        message: 'Please explain why you are claiming this item'
      })
    }

    const item = await Item.findById(req.params.id)

    if (!item) {
      return res.status(404).json({
        message: 'Item not found'
      })
    }

    if (item.type !== 'Found') {
      return res.status(400).json({
        message: 'Only found items can receive claims'
      })
    }

    if (item.status !== 'Open') {
      return res.status(400).json({
        message: 'This item is no longer available for claims'
      })
    }

    if (item.owner.toString() === req.user.id) {
      return res.status(403).json({
        message: 'You cannot claim your own report'
      })
    }

    const existingClaim = await Claim.findOne({
      item: item._id,
      claimant: req.user.id,
      status: { $in: ['Pending', 'Approved'] }
    })

    if (existingClaim) {
      return res.status(409).json({
        message: 'You already have an active claim for this item'
      })
    }

    const claim = await Claim.create({
      item: item._id,
      claimant: req.user.id,
      message: message.trim()
    })

    res.status(201).json({
      message: 'Claim submitted successfully',
      claim
    })
  } catch (error) {
    console.error('Submit claim error:', error)

    res.status(500).json({
      message: 'Could not submit claim'
    })
  }
})

// ================= GET MY CLAIMS =================

app.get('/api/claims/mine', authenticateToken, async (req, res) => {
  try {
    const sent = await Claim.find({
      claimant: req.user.id
    })
      .populate({
        path: 'item',
        populate: { path: 'owner', select: 'name email' }
      })
      .sort({ createdAt: -1 })

    const myItems = await Item.find({
      owner: req.user.id
    }).select('_id')

    const itemIds = myItems.map(item => item._id)

    const received = await Claim.find({
      item: { $in: itemIds }
    })
      .populate('claimant', 'name email')
      .populate('item', 'name category type image location status')
      .sort({ createdAt: -1 })

    res.json({
      success: true,
      sent,
      received
    })
  } catch (error) {
    console.error('Fetch claims error:', error)

    res.status(500).json({
      message: 'Could not fetch claims'
    })
  }
})

// ================= GET CLAIMS FOR MY ITEM =================

app.get('/api/items/:id/claims', authenticateToken, async (req, res) => {
  try {
    const item = await Item.findOne({
      _id: req.params.id,
      owner: req.user.id
    })

    if (!item) {
      return res.status(404).json({
        message: 'Item not found or not yours'
      })
    }

    const claims = await Claim.find({
      item: item._id
    })
      .populate('claimant', 'name email')
      .sort({ createdAt: -1 })

    res.json({
      success: true,
      claims
    })
  } catch (error) {
    console.error('Fetch item claims error:', error)

    res.status(500).json({
      message: 'Could not fetch item claims'
    })
  }
})

// ================= APPROVE OR REJECT CLAIM =================

app.patch('/api/claims/:id/review', authenticateToken, async (req, res) => {
  try {
    const decision = req.body.decision

    if (!['approve', 'reject'].includes(decision)) {
      return res.status(400).json({
        message: 'Decision must be approve or reject'
      })
    }

    const claim = await Claim.findById(req.params.id)

    if (!claim) {
      return res.status(404).json({
        message: 'Claim not found'
      })
    }

    const item = await Item.findById(claim.item)

    if (!item || item.owner.toString() !== req.user.id) {
      return res.status(403).json({
        message: 'Only the item owner can review this claim'
      })
    }

    if (claim.status !== 'Pending') {
      return res.status(400).json({
        message: 'This claim has already been reviewed'
      })
    }

    if (decision === 'reject') {
      claim.status = 'Rejected'
      claim.reviewedAt = new Date()
      await claim.save()

      return res.json({
        message: 'Claim rejected successfully',
        claim
      })
    }

    const updatedItem = await Item.findOneAndUpdate(
      { _id: item._id, status: 'Open' },
      { $set: { status: 'Claimed' } },
      { new: true }
    )

    if (!updatedItem) {
      return res.status(409).json({
        message: 'This item is no longer available'
      })
    }

    claim.status = 'Approved'
    claim.reviewedAt = new Date()

    try {
      await claim.save()
    } catch (error) {
      await Item.findByIdAndUpdate(item._id, {
        $set: { status: 'Open' }
      })
      throw error
    }

    // Reject other pending claims for this item.
    await Claim.updateMany(
      {
        item: item._id,
        _id: { $ne: claim._id },
        status: 'Pending'
      },
      {
        $set: {
          status: 'Rejected',
          reviewedAt: new Date()
        }
      }
    )

    res.json({
      message: 'Claim approved successfully',
      claim
    })
  } catch (error) {
    console.error('Review claim error:', error)

    res.status(500).json({
      message: 'Could not review claim'
    })
  }
})

// ================= CONFIRM ITEM RECOVERY =================

app.patch('/api/claims/:id/complete', authenticateToken, async (req, res) => {
  try {
    const claim = await Claim.findById(req.params.id)

    if (!claim) {
      return res.status(404).json({
        message: 'Claim not found'
      })
    }

    const item = await Item.findById(claim.item)

    if (!item || item.owner.toString() !== req.user.id) {
      return res.status(403).json({
        message: 'Only the item owner can confirm recovery'
      })
    }

    if (claim.status !== 'Approved' || item.status !== 'Claimed') {
      return res.status(400).json({
        message: 'Only approved claims can be marked as recovered'
      })
    }

    item.status = 'Resolved'
    claim.status = 'Completed'
    claim.completedAt = new Date()

    await item.save()
    await claim.save()

    res.json({
      message: 'Item marked as recovered successfully',
      claim,
      item
    })
  } catch (error) {
    console.error('Complete claim error:', error)

    res.status(500).json({
      message: 'Could not complete recovery'
    })
  }
})

// ================= ERROR HANDLER =================

app.use((err, req, res, next) => {
  console.error('Server error:', err.message)

  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({
        message: 'Image must be smaller than 5 MB'
      })
    }

    return res.status(400).json({
      message: err.message
    })
  }

  if (err.message && err.message.includes('Only JPG, PNG and WEBP')) {
    return res.status(400).json({
      message: err.message
    })
  }

  res.status(500).json({
    message: 'Internal server error'
  })
})

// ================= START SERVER =================

const PORT = process.env.PORT || 5000

mongoose.connect(process.env.MONGO_URI)
  .then(() => {
    console.log('MongoDB connected successfully!')

    app.listen(PORT, () => {
      console.log(`Server running at http://localhost:${PORT}`)
    })
  })
  .catch(error => {
    console.error('MongoDB connection failed:', error.message)
    process.exit(1)
  })
