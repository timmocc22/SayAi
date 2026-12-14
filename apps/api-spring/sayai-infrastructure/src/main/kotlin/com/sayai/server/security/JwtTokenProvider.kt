package com.sayai.server.security

import com.sayai.server.common.context.UserPrincipal
import com.sayai.server.config.SayAiProperties
import io.jsonwebtoken.Jwts
import io.jsonwebtoken.security.Keys
import java.nio.charset.StandardCharsets
import java.security.MessageDigest
import java.time.Instant
import java.util.Date
import javax.crypto.SecretKey
import org.springframework.stereotype.Component

@Component
class JwtTokenProvider(properties: SayAiProperties) {

    private val signingKey: SecretKey
    private val expirationSeconds: Long = properties.security.jwtExpirationSeconds

    init {
        val keyBytes = MessageDigest.getInstance("SHA-256")
            .digest(properties.security.jwtSecret.toByteArray(StandardCharsets.UTF_8))
        signingKey = Keys.hmacShaKeyFor(keyBytes)
    }

    fun generateToken(user: UserPrincipal): String {
        val now = Instant.now()
        return Jwts.builder()
            .subject(user.userId)
            .claim("email", user.email)
            .claim("username", user.username)
            .claim("defaultWorkspaceId", user.defaultWorkspaceId)
            .issuedAt(Date.from(now))
            .expiration(Date.from(now.plusSeconds(expirationSeconds)))
            .signWith(signingKey)
            .compact()
    }

    fun parseToken(token: String): UserPrincipal {
        val claims = Jwts.parser()
            .verifyWith(signingKey)
            .build()
            .parseSignedClaims(token)
            .payload
        return UserPrincipal(
            userId = claims.subject,
            email = claims.get("email", String::class.java).orEmpty(),
            username = claims.get("username", String::class.java).orEmpty(),
            defaultWorkspaceId = claims.get("defaultWorkspaceId", String::class.java),
        )
    }
}
