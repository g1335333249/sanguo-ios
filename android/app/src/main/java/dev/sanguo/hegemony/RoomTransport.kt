package dev.sanguo.hegemony

import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.Inet6Address
import java.net.InetAddress
import java.net.Proxy
import java.net.URI
import java.net.URL

internal object RoomTransport {
    private val endpoint = Regex("(.*/)?v1/rooms(/([0-9]{6}|[0-9A-F]{8})(/(join|start|command|leave|profile|nudge|dismiss))?)?")

    fun request(message: JSONObject): JSONObject {
        val uri = URI(message.getString("url"))
        require(uri.scheme in setOf("http", "https") && uri.host != null)
        require(uri.rawUserInfo == null && uri.rawFragment == null && endpoint.matches(uri.path))
        val token = message.getString("token")
        require(token.isEmpty() || token.matches(Regex("[0-9a-f]{64}")))
        val body = message.getString("body")
        val conn = connection(uri)
        try {
            conn.instanceFollowRedirects = false
            conn.connectTimeout = 10000
            conn.readTimeout = 12000
            conn.useCaches = false
            if (token.isNotEmpty()) conn.setRequestProperty("Authorization", "Bearer $token")
            if (body.isNotEmpty()) {
                conn.requestMethod = "POST"
                conn.doOutput = true
                conn.setRequestProperty("Content-Type", "application/json")
                conn.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
            }
            val status = conn.responseCode
            val stream = if (status in 200..299) conn.inputStream else conn.errorStream
            val text = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() }.orEmpty()
            return JSONObject().put("status", status).put("text", text)
        } finally {
            conn.disconnect()
        }
    }

    private fun connection(uri: URI): HttpURLConnection {
        if (uri.scheme == "https") return uri.toURL().openConnection() as HttpURLConnection
        // LAN servers have user-configured addresses. Pin HTTP to the local address we checked.
        val ip = InetAddress.getAllByName(uri.host).firstOrNull { addr ->
            addr.isLoopbackAddress || addr.isSiteLocalAddress || addr.isLinkLocalAddress ||
                (addr is Inet6Address && (addr.address[0].toInt() and 0xfe) == 0xfc)
        } ?: throw IllegalArgumentException("Public servers require HTTPS")
        val url = URL("http", ip.hostAddress, uri.port, uri.toURL().file)
        return url.openConnection(Proxy.NO_PROXY) as HttpURLConnection
    }
}
