pub fn is_one(n:i32) -> bool { return n == 1 }

#[cfg(test)]
mod tests {
    #[test]
    fn passes() {
        assert!(super::is_one(1));
    }

    #[test]
    fn breaks() {
        assert!(super::is_one(2), "two is not one");
    }
}
