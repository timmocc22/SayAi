package com.sayai.server.common.exception

import org.springframework.http.HttpStatus

class ApiException(
    val status: HttpStatus,
    override val message: String,
) : RuntimeException(message) {

    companion object {
        fun badRequest(message: String) = ApiException(HttpStatus.BAD_REQUEST, message)
        fun unauthorized(message: String) = ApiException(HttpStatus.UNAUTHORIZED, message)
        fun forbidden(message: String) = ApiException(HttpStatus.FORBIDDEN, message)
        fun notFound(message: String) = ApiException(HttpStatus.NOT_FOUND, message)
        fun conflict(message: String) = ApiException(HttpStatus.CONFLICT, message)
        fun payloadTooLarge(message: String) = ApiException(HttpStatus.PAYLOAD_TOO_LARGE, message)
    }
}
