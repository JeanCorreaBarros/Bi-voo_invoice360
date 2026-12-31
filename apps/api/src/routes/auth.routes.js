import { Router } from 'express'
import { login, session, updateProfile, updatePassword, updateAvatar } from '../controllers/auth.controller.js'
import * as reset from '../modules/passwordReset/passwordReset.controller.js'
import { auth } from '../middlewares/auth.middleware.js'
import { avatarUpload } from '../middlewares/avatarUpload.js'

const router = Router()

router.post('/login', login)

// Recuperar la contraseña: sin sesión, porque quien la olvidó no puede entrar.
router.post('/forgot-password', reset.request)
router.post('/reset-password/check', reset.check)
router.post('/reset-password', reset.confirm)

router.get('/session', auth, session)

// Profile routes
router.put('/profile', auth, updateProfile)
router.put('/password', auth, updatePassword)
router.patch('/avatar', auth, avatarUpload.single('avatar'), updateAvatar)

export default router
